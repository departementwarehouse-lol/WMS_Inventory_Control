import dotenv from 'dotenv';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { sql } from 'drizzle-orm';
import bcrypt from 'bcryptjs';
import * as masterSchema from '../src/db/schema/master';
import * as warehouseSchema from '../src/db/schema/warehouse';

dotenv.config({ path: '.env.local' });

type Target = 'MASTER' | 'EPIC' | 'GEA';
type Snapshot = {
  spreadsheets?: Record<string, SpreadsheetSnapshot>;
  [k: string]: unknown;
};
type SpreadsheetSnapshot = {
  target?: string;
  spreadsheetId?: string;
  exportedAt?: string;
  tabsMeta?: Array<{ name: string; headers: string[]; rowCount: number }>;
  tabs?: Record<string, Array<Record<string, string>>>;
  error?: string;
};

type Row = Record<string, unknown>;
const BATCH_SIZE = 200;

function argValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  for (const a of process.argv.slice(2)) {
    if (a.startsWith(prefix)) return a.slice(prefix.length);
  }
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) return process.argv[idx + 1];
  return undefined;
}
function hasFlag(name: string): boolean {
  return process.argv.slice(2).includes(`--${name}`);
}
function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`[migrate] Missing env "${name}". Set it in .env.local.`);
  return v;
}
function normalizeText(v: unknown): string { return String(v ?? '').trim(); }
function normalizeHeaderKey(k: string): string { return normalizeText(k).toLowerCase().replace(/[^a-z0-9]+/g, ''); }
function hasAnyValue(row: Row): boolean { return Object.values(row).some((v) => normalizeText(v) !== ''); }

function getField(row: Row, ...keys: string[]): string {
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(row, k)) {
      const val = normalizeText(row[k]);
      if (val !== '') return val;
    }
  }
  const normMap = new Map<string, string>();
  for (const [rk, rv] of Object.entries(row)) {
    const nk = normalizeHeaderKey(rk);
    if (!nk) continue;
    if (!normMap.has(nk)) normMap.set(nk, normalizeText(rv));
  }
  for (const k of keys) {
    const nk = normalizeHeaderKey(k);
    const v = normMap.get(nk);
    if (v !== undefined && v !== '') return v;
  }
  return '';
}
function getFieldRaw(row: Row, ...keys: string[]): string {
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(row, k)) return normalizeText(row[k]);
  }
  const normMap = new Map<string, string>();
  for (const [rk, rv] of Object.entries(row)) {
    const nk = normalizeHeaderKey(rk);
    if (!nk || normMap.has(nk)) continue;
    normMap.set(nk, normalizeText(rv));
  }
  for (const k of keys) {
    const nk = normalizeHeaderKey(k);
    if (normMap.has(nk)) return normMap.get(nk) as string;
  }
  return '';
}

function parseNumberStr(value: unknown): string {
  let text = normalizeText(value);
  if (!text) return '0';
  text = text.replace(/\s/g, '').replace(/[^0-9,.-]/g, '');
  if (!text || text === '-' || text === '.' || text === ',' || text === '-.' || text === '-,') return '0';
  const hasComma = text.includes(',');
  const hasDot = text.includes('.');
  if (hasComma && hasDot) {
    if (text.lastIndexOf(',') > text.lastIndexOf('.')) {
      text = text.replace(/\./g, '').replace(/,/g, '.');
    } else {
      text = text.replace(/,/g, '');
    }
  } else if (hasComma) {
    const parts = text.split(',');
    if (parts.length === 2 && parts[1].length === 3 && parts[0].length > 0) {
      text = parts.join('');
    } else {
      text = text.replace(/,/g, '.');
    }
  }
  // single dot: keep as decimal (safer for qty/hpp)
  const n = Number(text);
  if (!Number.isFinite(n)) return '0';
  return String(n);
}
function parseInteger(value: unknown): number {
  const n = Number(parseNumberStr(value));
  if (!Number.isFinite(n)) return 0;
  return Math.trunc(n);
}
function parseNumericStr(value: unknown, decimals?: number): string {
  const n = Number(parseNumberStr(value));
  if (!Number.isFinite(n)) return decimals !== undefined ? (0).toFixed(decimals) : '0';
  if (decimals !== undefined) return n.toFixed(decimals);
  return String(n);
}

const WITA_OFFSET_MS = 8 * 60 * 60 * 1000;
function pad2(n: number): string { return n < 10 ? `0${n}` : String(n); }
function parseDateToYmd(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date && !isNaN(value.getTime())) {
    const d = new Date(value.getTime() + WITA_OFFSET_MS);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = Math.round((value - 25569) * 86400 * 1000);
    const d = new Date(ms + WITA_OFFSET_MS);
    if (isNaN(d.getTime())) return '';
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }
  const text = normalizeText(value);
  if (!text) return '';
  let m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/);
  if (m) {
    const y = Number(m[1]); const mo = Number(m[2]); const da = Number(m[3]);
    if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) return `${m[1]}-${pad2(mo)}-${pad2(da)}`;
  }
  m = text.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})(?:[ T].*)?$/);
  if (m) {
    const a = Number(m[1]); const b = Number(m[2]); const y = Number(m[3]);
    let day = a; let month = b;
    if (a > 12 && b <= 12) { day = a; month = b; }
    else if (b > 12 && a <= 12) { day = b; month = a; }
    else { day = a; month = b; }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) return `${y}-${pad2(month)}-${pad2(day)}`;
  }
  const monthMap: Record<string, number> = {
    januari:1, jan:1, january:1, februari:2, feb:2, pebruari:2, peb:2, february:2,
    maret:3, mar:3, march:3, april:4, apr:4, mei:5, may:5, juni:6, jun:6, june:6,
    juli:7, jul:7, july:7, agustus:8, agu:8, agt:8, aug:8, august:8,
    september:9, sep:9, sept:9, oktober:10, okt:10, oct:10, october:10,
    november:11, nov:11, desember:12, des:12, dec:12, december:12,
  };
  m = text.match(/^(\d{1,2})\s+([A-Za-z]+)\.?,?\s+(\d{4})/);
  if (m) { const mo = monthMap[m[2].toLowerCase()]; if (mo) return `${m[3]}-${pad2(mo)}-${pad2(Number(m[1]))}`; }
  m = text.match(/^([A-Za-z]+)\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m) { const mo = monthMap[m[1].toLowerCase()]; if (mo) return `${m[3]}-${pad2(mo)}-${pad2(Number(m[2]))}`; }
  const parsed = new Date(text);
  if (!isNaN(parsed.getTime())) {
    const d = new Date(parsed.getTime() + WITA_OFFSET_MS);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }
  return '';
}
function normalizeDateOrEmpty(value: unknown): string | null { const ymd = parseDateToYmd(value); return ymd || null; }
function normalizeDateRequired(value: unknown, fallback = '1970-01-01'): string { return parseDateToYmd(value) || fallback; }

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}
function log(msg: string) { console.log(`[migrate] ${msg}`); }
function warn(msg: string) { console.warn(`[migrate][WARN] ${msg}`); }
function slugify(s: string): string {
  return normalizeText(s).toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 100);
}

type TableReport = { target: string; table: string; sourceRows: number; mapped: number; skippedEmpty: number; inserted: number; deduped: number; note?: string };
function emptyReport(target: string, table: string): TableReport {
  return { target, table, sourceRows: 0, mapped: 0, skippedEmpty: 0, inserted: 0, deduped: 0 };
}

async function loadSnapshotFromGas(target: Target): Promise<SpreadsheetSnapshot> {
  const url = requireEnv('GAS_WEBAPP_URL');
  const secret = requireEnv('MIGRATION_SECRET');
  log(`Fetching snapshot for ${target} from GAS...`);
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'EXPORT_MIGRATION_SNAPSHOT', secret, target }),
    redirect: 'follow',
  });
  const text = await res.text();
  let json: any;
  try { json = JSON.parse(text); } catch {
    throw new Error(`[migrate] GAS response for ${target} is not valid JSON: ${text.slice(0, 500)}`);
  }
  const payload = json && json.data ? json.data : json;
  if (json && json.status === 'error') {
    throw new Error(`[migrate] GAS error for ${target}: ${json.message || JSON.stringify(json)}`);
  }
  if (payload?.errors?.length) warn(`GAS reported errors: ${JSON.stringify(payload.errors)}`);
  const ss = payload?.spreadsheets?.[target];
  if (!ss) throw new Error(`[migrate] Snapshot for target ${target} not found in GAS response.`);
  if (ss.error) throw new Error(`[migrate] GAS snapshot error for ${target}: ${ss.error}`);
  log(`Snapshot ${target}: ${(ss.tabsMeta || []).length} tabs, exportedAt=${ss.exportedAt || '?'}`);
  return ss as SpreadsheetSnapshot;
}

function loadSnapshotFromFile(filePath: string): Snapshot {
  const abs = path.resolve(filePath);
  log(`Reading snapshot file: ${abs}`);
  const raw = fs.readFileSync(abs, 'utf8');
  const json = JSON.parse(raw);
  if (json?.spreadsheets) return json as Snapshot;
  if (json && (json.MASTER || json.EPIC || json.GEA)) return { spreadsheets: json } as Snapshot;
  if (json?.tabs && json?.target) return { spreadsheets: { [json.target]: json } } as Snapshot;
  return json as Snapshot;
}

function getTab(snapshot: SpreadsheetSnapshot | undefined, ...names: string[]): Row[] {
  if (!snapshot?.tabs) return [];
  const entries = Object.entries(snapshot.tabs);
  const norm = (s: string) => normalizeHeaderKey(s);
  for (const name of names) {
    const want = norm(name);
    for (const [tabName, rows] of entries) {
      if (norm(tabName) === want) return (rows || []) as Row[];
    }
  }
  return [];
}

function makeMasterDb() {
  const url = requireEnv('DATABASE_URL_MASTER');
  return drizzle(neon(url), { schema: masterSchema });
}
function makeWarehouseDb(envName: 'DATABASE_URL_EPIC' | 'DATABASE_URL_GEA') {
  const url = requireEnv(envName);
  return drizzle(neon(url), { schema: warehouseSchema });
}

function isBcryptHash(v: string): boolean { return /^\$2[aby]\$\d{2}\$/.test(v); }
function isSha256Hex(v: string): boolean { return /^[a-fA-F0-9]{64}$/.test(v); }

async function mapUser(row: Row): Promise<typeof masterSchema.users.$inferInsert | null> {
  const username = getField(row, 'Username', 'username');
  if (!username) return null;
  const namaLengkap = getField(row, 'Nama_Lengkap', 'nama_lengkap', 'Nama Lengkap') || username;
  const role = (normalizeText(getField(row, 'Role', 'role')) || 'STAFF').toUpperCase().slice(0, 20);
  const aktifRaw = getFieldRaw(row, 'Status_Aktif', 'aktif', 'Status', 'Active');
  let aktif = true;
  if (aktifRaw) {
    const v = aktifRaw.toLowerCase();
    if (['false','0','no','nonaktif','tidak aktif','inactive','off'].includes(v)) aktif = false;
  }
  let passwordHash = getField(row, 'PIN_Hash', 'password_hash', 'Password_Hash', 'Pin_Hash', 'PIN', 'Password');
  if (!passwordHash) {
    passwordHash = await bcrypt.hash(crypto.randomBytes(16).toString('hex'), 10);
    warn(`User ${username} has no password hash; generated random bcrypt hash (needs reset).`);
  } else if (isBcryptHash(passwordHash) || isSha256Hex(passwordHash)) {
    // keep existing hash
  } else {
    passwordHash = await bcrypt.hash(passwordHash, 10);
  }
  return { username, passwordHash, namaLengkap, role, aktif };
}

function mapMasterOutlet(row: Row): typeof masterSchema.masterOutlet.$inferInsert | null {
  const kodeOutlet = getField(row, 'Kode_Outlet', 'kode_outlet', 'ID_Outlet', 'Kode Outlet');
  const namaOutlet = getField(row, 'Nama_Outlet', 'nama_outlet', 'Nama_Outlet_Resmi', 'Nama Outlet') || kodeOutlet;
  if (!kodeOutlet && !namaOutlet) return null;
  const finalKode = (kodeOutlet || slugify(namaOutlet)).slice(0, 100);
  if (!finalKode) return null;
  const aktifRaw = getFieldRaw(row, 'Status_Aktif', 'aktif', 'Status', 'Status_Outlet');
  let aktif = true;
  if (aktifRaw) {
    const v = aktifRaw.toLowerCase();
    if (['false','0','no','nonaktif','tidak aktif','inactive','off'].includes(v)) aktif = false;
  }
  return {
    kodeOutlet: finalKode,
    namaOutlet: (namaOutlet || finalKode).slice(0, 255),
    kotaKab: getField(row, 'Kota_Kab', 'kota_kab', 'Kota', 'Kabupaten') || null,
    provinsi: getField(row, 'Provinsi', 'provinsi') || null,
    kategori: getField(row, 'Kategori', 'kategori') || null,
    picKontak: getField(row, 'PIC_Kontak', 'pic_kontak', 'PIC', 'Kontak') || null,
    alamat: getField(row, 'Alamat', 'alamat', 'Address') || null,
    aktif,
  };
}

function mapLeadTimeOutlet(row: Row): typeof masterSchema.leadTimeOutlet.$inferInsert | null {
  const kodeOutlet = getField(row, 'Kode_Outlet', 'kode_outlet', 'ID_Outlet');
  const namaOutlet = getField(row, 'Nama_Outlet', 'nama_outlet', 'Nama_Outlet_Resmi');
  if (!kodeOutlet && !namaOutlet) return null;
  const finalKode = (kodeOutlet || slugify(namaOutlet)).slice(0, 100);
  if (!finalKode) return null;
  const leadTimeHari = parseInteger(getFieldRaw(row, 'Lead_Time_Hari', 'lead_time_hari', 'Lead_Time', 'LeadTime'));
  return {
    kodeOutlet: finalKode,
    namaOutlet: (namaOutlet || null) as string | null,
    kotaKab: getField(row, 'Kota_Kab', 'kota_kab', 'Kota') || null,
    leadTimeHari: leadTimeHari >= 0 ? leadTimeHari : 0,
    ekspedisiDefault: getField(row, 'Ekspedisi_Default', 'ekspedisi_default', 'Ekspedisi') || null,
  };
}

function mapHrWatchlist(row: Row): typeof masterSchema.hrWatchlist.$inferInsert | null {
  const kodeOutlet = getField(row, 'Kode_Outlet', 'kode_outlet', 'ID_Watchlist', 'ID_Outlet');
  const namaOutlet = getField(row, 'Nama_Outlet_Resmi', 'Nama_Outlet', 'nama_outlet', 'Nama Outlet');
  if (!kodeOutlet && !namaOutlet) return null;
  const finalKode = (kodeOutlet || slugify(namaOutlet)).slice(0, 100);
  if (!finalKode) return null;
  const statusRaw = getField(row, 'Status_Pemantauan', 'Status_Monitoring', 'status_pemantauan', 'Status') || 'AKTIF';
  return {
    kodeOutlet: finalKode,
    namaOutlet: (namaOutlet || finalKode).slice(0, 255),
    kotaKab: getField(row, 'Kota_Kab', 'kota_kab', 'Kota') || null,
    tanggalMonitoring: normalizeDateOrEmpty(getFieldRaw(row, 'Tanggal_Monitoring', 'tanggal_monitoring', 'Target_Opening', 'Tanggal')),
    statusPemantauan: (normalizeText(statusRaw).toUpperCase() || 'AKTIF').slice(0, 50),
    catatan: getField(row, 'Catatan', 'catatan', 'Keterangan') || null,
    updatedBy: getField(row, 'Updated_By', 'updated_by', 'Dibuat_Oleh', 'PIC') || null,
  };
}

function mapAppConfig(row: Row): typeof masterSchema.appConfig.$inferInsert | null {
  const key = getField(row, 'Key', 'key', 'Config_Key', 'Nama_Config');
  if (!key) return null;
  const value = getFieldRaw(row, 'Value', 'value', 'Config_Value', 'Nilai');
  return { key: key.slice(0, 150), value: value ?? '' };
}

function mapMasterBarang(row: Row): typeof warehouseSchema.masterBarang.$inferInsert | null {
  const kodeBarang = getField(row, 'Kode_Barang', 'kode_barang', 'Kode_SKU', 'Kode SKU', 'SKU');
  if (!kodeBarang) return null;
  const namaBarang = getField(row, 'Nama_Barang', 'nama_barang', 'Nama SKU', 'Nama_Barang_SKU') || kodeBarang;
  const aktifRaw = getFieldRaw(row, 'Aktif', 'aktif', 'Status_Aktif', 'Status');
  let aktif = true;
  if (aktifRaw) {
    const v = aktifRaw.toLowerCase();
    if (['false','0','no','nonaktif','tidak aktif','inactive','off'].includes(v)) aktif = false;
  }
  return {
    kodeBarang: kodeBarang.slice(0, 100),
    namaBarang: namaBarang.slice(0, 255),
    kategori: getField(row, 'Kategori', 'kategori') || null,
    satuan: (getField(row, 'Satuan', 'satuan', 'UOM') || 'PCS').slice(0, 50),
    stokAwal: parseNumericStr(getFieldRaw(row, 'Stok_Awal', 'stok_awal', 'Stok Awal'), 3),
    minStok: parseNumericStr(getFieldRaw(row, 'Min_Stok', 'min_stok', 'Min Stok', 'Minimum_Stok'), 3),
    hppSatuan: parseNumericStr(getFieldRaw(row, 'HPP_Satuan', 'hpp_satuan', 'HPP', 'Harga_HPP_Aktif', 'Harga_HPP', 'Harga HPP'), 2),
    aktif,
  };
}


function normalizeStatusQc(raw: string): string {
  const v = normalizeText(raw).toUpperCase();
  if (!v) return 'PASSED';
  if (['PASSED','PASS','LOLOS','OK','RECEIVED','COMPLETED','PUTAWAY_COMPLETED','QC_COMPLETED'].includes(v)) return 'PASSED';
  if (['PARTIAL','SEBAGIAN'].includes(v)) return 'PARTIAL';
  if (['FAILED','FAIL','REJECT','REJECTED','KARANTINA'].includes(v)) return 'FAILED';
  if (['PENDING','PENDING_PUTAWAY','DRAFT','NEW'].includes(v)) return 'PENDING';
  return v.slice(0, 50);
}

function mapInbound(row: Row): typeof warehouseSchema.inboundLog.$inferInsert | null {
  const noDokumen = getField(row, 'No_Dokumen', 'no_dokumen', 'ID_Inbound', 'No Dokumen', 'No_DO_Inbound', 'No PO');
  const kodeBarang = getField(row, 'Kode_Barang', 'kode_barang', 'Kode_SKU', 'Kode SKU', 'SKU');
  if (!noDokumen || !kodeBarang) return null;
  const tanggal = normalizeDateRequired(getFieldRaw(row, 'Tanggal', 'tanggal', 'Tanggal_Terima', 'Tgl_Terima'), '1970-01-01');
  return {
    noDokumen: noDokumen.slice(0,150),
    tanggal,
    supplier: getField(row, 'Supplier', 'supplier', 'Nama_Supplier') || null,
    kodeBarang: kodeBarang.slice(0,100),
    namaBarang: getField(row, 'Nama_Barang', 'nama_barang', 'Nama SKU') || null,
    qtyDiterima: parseNumericStr(getFieldRaw(row, 'Qty_Diterima', 'qty_diterima', 'Qty_RCV', 'Qty_Terima', 'Qty'), 3),
    qtyLolosQc: parseNumericStr(getFieldRaw(row, 'Qty_Lolos_QC', 'qty_lolos_qc', 'Qty_QC_Pass', 'Qty_Lolos'), 3),
    qtyReject: parseNumericStr(getFieldRaw(row, 'Qty_Reject', 'qty_reject', 'Qty_Karantina', 'Qty_Rijek'), 3),
    statusQc: normalizeStatusQc(getField(row, 'Status_QC', 'status_qc', 'Status', 'Status_Putaway')),
    pic: getField(row, 'PIC', 'pic', 'Received_By', 'Diterima_Oleh') || null,
    catatan: getField(row, 'Catatan', 'catatan', 'Keterangan', 'Notes') || null,
  };
}

function normalizeOutboundStatus(raw: string): string {
  const v = normalizeText(raw).toUpperCase();
  if (!v) return 'DRAFT';
  if (['DRAFT'].includes(v)) return 'DRAFT';
  if (['PICK','PICKING','PICKED','PACKING','PACKED','CHECKING','CHECKED','PENDING','PENDING_PICKING','PENDING_PICK','WAITING','NEW'].includes(v)) return 'PICKED';
  if (['DISPATCH','DISPATCHED','SHIPPED','IN_TRANSIT'].includes(v)) return 'DISPATCHED';
  if (['DELIVERED','COMPLETED','TERKIRIM','SELESAI'].includes(v)) return 'DELIVERED';
  if (['CANCEL','CANCELLED','VOID','BATAL','DIBATALKAN'].includes(v)) return 'CANCELLED';
  return v.slice(0, 30);
}

function mapOutbound(row: Row): typeof warehouseSchema.outboundLog.$inferInsert | null {
  const noDo = getField(row, 'No_DO', 'no_do', 'ID_Outbound', 'No DO', 'NoDO');
  const kodeBarang = getField(row, 'Kode_Barang', 'kode_barang', 'Kode_SKU', 'Kode SKU', 'SKU');
  if (!noDo || !kodeBarang) return null;
  const tanggalOrder = normalizeDateRequired(getFieldRaw(row, 'Tanggal_Order', 'tanggal_order', 'Tanggal', 'Tanggal_Pick', 'Tanggal_Dispatch'), '1970-01-01');
  const namaOutlet = getField(row, 'Nama_Outlet', 'nama_outlet', 'Tujuan_Customer', 'Outlet', 'Customer') || null;
  const kodeOutlet = (getField(row, 'Kode_Outlet', 'kode_outlet', 'ID_Outlet') || slugify(namaOutlet || '') || 'UNKNOWN').slice(0,100);
  const ltRaw = getFieldRaw(row, 'Lead_Time_Hari', 'lead_time_hari', 'Lead_Time');
  const selRaw = getFieldRaw(row, 'Selisih_Hari', 'selisih_hari', 'Selisih');
  return {
    noDo: noDo.slice(0,150),
    tanggalOrder,
    tanggalPick: normalizeDateOrEmpty(getFieldRaw(row, 'Tanggal_Pick', 'tanggal_pick')),
    tanggalDispatch: normalizeDateOrEmpty(getFieldRaw(row, 'Tanggal_Dispatch', 'tanggal_dispatch', 'Tgl_Dispatch')),
    tglAktualTiba: normalizeDateOrEmpty(getFieldRaw(row, 'Tgl_Aktual_Tiba', 'tgl_aktual_tiba', 'Tanggal_Tiba', 'Tgl_Tiba')),
    kodeOutlet,
    namaOutlet: namaOutlet ? namaOutlet.slice(0,255) : null,
    kodeBarang: kodeBarang.slice(0,100),
    namaBarang: getField(row, 'Nama_Barang', 'nama_barang', 'Nama SKU') || null,
    qty: parseNumericStr(getFieldRaw(row, 'Qty', 'qty', 'Qty_Pick', 'Qty_Order', 'Jumlah'), 3),
    status: normalizeOutboundStatus(getField(row, 'Status', 'status', 'Status_Kirim', 'Status_Outbound')),
    ekspedisi: getField(row, 'Ekspedisi', 'ekspedisi', 'Expedisi') || null,
    noResi: getField(row, 'No_Resi', 'no_resi', 'Resi') || null,
    leadTimeHari: ltRaw !== '' ? parseInteger(ltRaw) : null,
    selisihHari: selRaw !== '' ? parseInteger(selRaw) : null,
    pic: getField(row, 'PIC', 'pic', 'Picker', 'Driver') || null,
    catatan: getField(row, 'Catatan', 'catatan', 'Keterangan', 'Notes') || null,
  };
}

function mapStockOpname(row: Row): typeof warehouseSchema.stockOpname.$inferInsert | null {
  const kodeBarang = getField(row, 'Kode_Barang', 'kode_barang', 'Kode_SKU', 'Kode SKU', 'SKU');
  if (!kodeBarang) return null;
  const tanggalSo = normalizeDateRequired(getFieldRaw(row, 'Tanggal_SO', 'tanggal_so', 'Tanggal', 'Tgl_SO'), '1970-01-01');
  const periodeRaw = getField(row, 'Periode', 'periode');
  const periode = /^\d{4}-\d{2}$/.test(periodeRaw) ? periodeRaw : (tanggalSo ? tanggalSo.slice(0, 7) : '');
  if (!periode) return null;
  const stokSistem = parseNumericStr(getFieldRaw(row, 'Stok_Sistem', 'stok_sistem', 'Qty_Sistem'), 3);
  const stokFisik = parseNumericStr(getFieldRaw(row, 'Stok_Fisik', 'stok_fisik', 'Qty_Fisik'), 3);
  const selisihRaw = getFieldRaw(row, 'Selisih', 'selisih');
  const selisih = selisihRaw ? parseNumericStr(selisihRaw, 3) : (Number(stokFisik) - Number(stokSistem)).toFixed(3);
  return {
    periode,
    tanggalSo,
    kodeBarang: kodeBarang.slice(0,100),
    namaBarang: getField(row, 'Nama_Barang', 'nama_barang', 'Nama SKU') || null,
    stokSistem,
    stokFisik,
    selisih,
    statusRekonsiliasi: (getField(row, 'Status_Rekonsiliasi', 'status_rekonsiliasi', 'Status_SO', 'Status') || 'OPEN').slice(0,50),
    alasanSelisih: getField(row, 'Alasan_Selisih', 'alasan_selisih', 'Alasan_Reject', 'Catatan', 'Keterangan') || null,
    pic: getField(row, 'PIC', 'pic', 'Approved_By', 'Dibuat_Oleh') || null,
  };
}

function mapPengajuanOrder(row: Row): typeof warehouseSchema.pengajuanOrder.$inferInsert | null {
  const noPoSupplier = getField(row, 'No_PO_Supplier', 'no_po_supplier', 'No_Surat', 'No PO', 'No_PO');
  const kodeBarang = getField(row, 'Kode_Barang', 'kode_barang', 'Kode_SKU', 'Kode SKU', 'SKU');
  if (!noPoSupplier || !kodeBarang) return null;
  return {
    noPoSupplier: noPoSupplier.slice(0,150),
    tanggalPengajuan: normalizeDateRequired(getFieldRaw(row, 'Tanggal_Pengajuan', 'tanggal_pengajuan', 'Tanggal', 'Tgl_Pengajuan'), '1970-01-01'),
    supplier: getField(row, 'Supplier', 'supplier', 'Nama_Supplier') || null,
    kodeBarang: kodeBarang.slice(0,100),
    namaBarang: getField(row, 'Nama_Barang', 'nama_barang', 'Nama SKU') || null,
    qtyOrder: parseNumericStr(getFieldRaw(row, 'Qty_Order', 'qty_order', 'Qty', 'Jumlah'), 3),
    qtyTerealisasi: parseNumericStr(getFieldRaw(row, 'Qty_Terealisasi', 'qty_teralisasi', 'Qty_Received'), 3),
    estimasiTiba: normalizeDateOrEmpty(getFieldRaw(row, 'Estimasi_Tiba', 'estimasi_tiba', 'Tgl_Jatuh_Tempo', 'ETA')),
    status: (getField(row, 'Status', 'status', 'Status_Pengajuan') || 'ON_PROGRESS').slice(0,50),
    catatan: getField(row, 'Catatan', 'catatan', 'Keterangan', 'Notes') || null,
  };
}

async function upsertByConflict(
  db: any,
  table: any,
  rows: any[],
  conflictTarget: any,
  updateSet: Record<string, any>,
): Promise<number> {
  let count = 0;
  for (const batch of chunk(rows, BATCH_SIZE)) {
    if (!batch.length) continue;
    await db.insert(table).values(batch).onConflictDoUpdate({ target: conflictTarget, set: updateSet });
    count += batch.length;
  }
  return count;
}

async function insertRows(db: any, table: any, rows: any[]): Promise<number> {
  let count = 0;
  for (const batch of chunk(rows, BATCH_SIZE)) {
    if (!batch.length) continue;
    await db.insert(table).values(batch);
    count += batch.length;
  }
  return count;
}

function rowFingerprint(obj: Record<string, unknown>, keys: string[]): string {
  const data = keys.map((k) => normalizeText((obj as any)[k])).join('|');
  return crypto.createHash('sha1').update(data).digest('hex');
}

async function migrateMasterTarget(snapshot: SpreadsheetSnapshot, fresh: boolean): Promise<TableReport[]> {
  const db = makeMasterDb();
  const reports: TableReport[] = [];

  // users
  {
    const r = emptyReport('MASTER', 'users');
    const rows = getTab(snapshot, 'Daftar_Pengguna', 'Users', 'User');
    r.sourceRows = rows.length;
    const mapped: Array<typeof masterSchema.users.$inferInsert> = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (!hasAnyValue(row)) { r.skippedEmpty++; continue; }
      const m = await mapUser(row);
      if (!m || !m.username) { r.skippedEmpty++; continue; }
      const k = m.username.toLowerCase();
      if (seen.has(k)) { r.deduped++; continue; }
      seen.add(k);
      mapped.push(m); r.mapped++;
    }
    if (fresh && mapped.length > 0) { log('  [fresh] deleting users'); await db.delete(masterSchema.users); }
    for (const batch of chunk(mapped, BATCH_SIZE)) {
      if (!batch.length) continue;
      await db.insert(masterSchema.users).values(batch).onConflictDoUpdate({
        target: masterSchema.users.username,
        set: {
          passwordHash: sql`excluded.password_hash`,
          namaLengkap: sql`excluded.nama_lengkap`,
          role: sql`excluded.role`,
          aktif: sql`excluded.aktif`,
        },
      });
      r.inserted += batch.length;
    }
    reports.push(r);
    log(`  users: source=${r.sourceRows} mapped=${r.mapped} upserted=${r.inserted} skipped=${r.skippedEmpty} deduped=${r.deduped}`);
  }

  // master_outlet
  {
    const r = emptyReport('MASTER', 'master_outlet');
    const rows = getTab(snapshot, 'Master_Outlet', 'master_outlet');
    r.sourceRows = rows.length;
    const mapped: Array<typeof masterSchema.masterOutlet.$inferInsert> = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (!hasAnyValue(row)) { r.skippedEmpty++; continue; }
      const m = mapMasterOutlet(row);
      if (!m) { r.skippedEmpty++; continue; }
      const k = m.kodeOutlet.toLowerCase();
      if (seen.has(k)) { r.deduped++; continue; }
      seen.add(k); mapped.push(m); r.mapped++;
    }
    if (fresh && mapped.length > 0) { log('  [fresh] deleting master_outlet'); await db.delete(masterSchema.masterOutlet); }
    for (const batch of chunk(mapped, BATCH_SIZE)) {
      if (!batch.length) continue;
      await db.insert(masterSchema.masterOutlet).values(batch).onConflictDoUpdate({
        target: masterSchema.masterOutlet.kodeOutlet,
        set: {
          namaOutlet: sql`excluded.nama_outlet`,
          kotaKab: sql`excluded.kota_kab`,
          provinsi: sql`excluded.provinsi`,
          kategori: sql`excluded.kategori`,
          picKontak: sql`excluded.pic_kontak`,
          alamat: sql`excluded.alamat`,
          aktif: sql`excluded.aktif`,
          updatedAt: sql`now()`,
        },
      });
      r.inserted += batch.length;
    }
    reports.push(r);
    log(`  master_outlet: source=${r.sourceRows} mapped=${r.mapped} upserted=${r.inserted} skipped=${r.skippedEmpty} deduped=${r.deduped}`);
  }

  // lead_time_outlet
  {
    const r = emptyReport('MASTER', 'lead_time_outlet');
    const rows = getTab(snapshot, 'Lead_Time_Outlet', 'lead_time_outlet', 'LeadTime_Outlet');
    r.sourceRows = rows.length;
    const mapped: Array<typeof masterSchema.leadTimeOutlet.$inferInsert> = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (!hasAnyValue(row)) { r.skippedEmpty++; continue; }
      const m = mapLeadTimeOutlet(row);
      if (!m) { r.skippedEmpty++; continue; }
      const k = m.kodeOutlet.toLowerCase();
      if (seen.has(k)) { r.deduped++; continue; }
      seen.add(k); mapped.push(m); r.mapped++;
    }
    if (fresh && mapped.length > 0) { log('  [fresh] deleting lead_time_outlet'); await db.delete(masterSchema.leadTimeOutlet); }
    for (const batch of chunk(mapped, BATCH_SIZE)) {
      if (!batch.length) continue;
      await db.insert(masterSchema.leadTimeOutlet).values(batch).onConflictDoUpdate({
        target: masterSchema.leadTimeOutlet.kodeOutlet,
        set: {
          namaOutlet: sql`excluded.nama_outlet`,
          kotaKab: sql`excluded.kota_kab`,
          leadTimeHari: sql`excluded.lead_time_hari`,
          ekspedisiDefault: sql`excluded.ekspedisi_default`,
          updatedAt: sql`now()`,
        },
      });
      r.inserted += batch.length;
    }
    reports.push(r);
    log(`  lead_time_outlet: source=${r.sourceRows} mapped=${r.mapped} upserted=${r.inserted} skipped=${r.skippedEmpty} deduped=${r.deduped}`);
  }

  // hr_watchlist
  {
    const r = emptyReport('MASTER', 'hr_watchlist');
    const rows = getTab(snapshot, 'HR_Watchlist_Cabang', 'HR_Watchlist', 'hr_watchlist', 'HR Watchlist');
    r.sourceRows = rows.length;
    const mapped: Array<typeof masterSchema.hrWatchlist.$inferInsert> = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (!hasAnyValue(row)) { r.skippedEmpty++; continue; }
      const m = mapHrWatchlist(row);
      if (!m) { r.skippedEmpty++; continue; }
      const k = m.kodeOutlet.toLowerCase();
      if (seen.has(k)) { r.deduped++; continue; }
      seen.add(k); mapped.push(m); r.mapped++;
    }
    if (fresh && mapped.length > 0) { log('  [fresh] deleting hr_watchlist'); await db.delete(masterSchema.hrWatchlist); }
    for (const batch of chunk(mapped, BATCH_SIZE)) {
      if (!batch.length) continue;
      await db.insert(masterSchema.hrWatchlist).values(batch).onConflictDoUpdate({
        target: masterSchema.hrWatchlist.kodeOutlet,
        set: {
          namaOutlet: sql`excluded.nama_outlet`,
          kotaKab: sql`excluded.kota_kab`,
          tanggalMonitoring: sql`excluded.tanggal_monitoring`,
          statusPemantauan: sql`excluded.status_pemantauan`,
          catatan: sql`excluded.catatan`,
          updatedBy: sql`excluded.updated_by`,
          updatedAt: sql`now()`,
        },
      });
      r.inserted += batch.length;
    }
    reports.push(r);
    log(`  hr_watchlist: source=${r.sourceRows} mapped=${r.mapped} upserted=${r.inserted} skipped=${r.skippedEmpty} deduped=${r.deduped}`);
  }

  // app_config
  {
    const r = emptyReport('MASTER', 'app_config');
    const rows = getTab(snapshot, 'App_Config', 'app_config', 'Config', 'AppConfig');
    r.sourceRows = rows.length;
    const mapped: Array<typeof masterSchema.appConfig.$inferInsert> = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (!hasAnyValue(row)) { r.skippedEmpty++; continue; }
      const m = mapAppConfig(row);
      if (!m) { r.skippedEmpty++; continue; }
      const k = m.key.toLowerCase();
      if (seen.has(k)) { r.deduped++; continue; }
      seen.add(k); mapped.push(m); r.mapped++;
    }
    if (fresh && mapped.length > 0) { log('  [fresh] deleting app_config'); await db.delete(masterSchema.appConfig); }
    for (const batch of chunk(mapped, BATCH_SIZE)) {
      if (!batch.length) continue;
      await db.insert(masterSchema.appConfig).values(batch).onConflictDoUpdate({
        target: masterSchema.appConfig.key,
        set: { value: sql`excluded.value`, updatedAt: sql`now()` },
      });
      r.inserted += batch.length;
    }
    reports.push(r);
    log(`  app_config: source=${r.sourceRows} mapped=${r.mapped} upserted=${r.inserted} skipped=${r.skippedEmpty} deduped=${r.deduped}`);
  }

  return reports;
}

async function migrateWarehouseTarget(
  target: 'EPIC' | 'GEA',
  snapshot: SpreadsheetSnapshot,
  masterSnapshot: SpreadsheetSnapshot | undefined,
  fresh: boolean,
): Promise<TableReport[]> {
  const db = makeWarehouseDb(target === 'EPIC' ? 'DATABASE_URL_EPIC' : 'DATABASE_URL_GEA');
  const reports: TableReport[] = [];

  // master_barang
  {
    const r = emptyReport(target, 'master_barang');
    let rows = getTab(snapshot, 'Master_Barang', 'master_barang', 'Barang', 'MasterBarang');
    let sourceLabel: string = target;
    if (rows.length === 0 && masterSnapshot) {
      const masterRows = getTab(masterSnapshot, 'Master_Barang', 'master_barang');
      if (masterRows.length > 0) {
        // If there is an Entitas column, filter by target; otherwise use all.
        const hasEntitas = masterRows.some((row) => getField(row, 'Entitas', 'entitas', 'Entity') !== '');
        rows = hasEntitas
          ? masterRows.filter((row) => {
              const e = getField(row, 'Entitas', 'entitas', 'Entity').toUpperCase();
              return e === target || e.includes(target);
            })
          : masterRows;
        sourceLabel = hasEntitas ? `MASTER(filtered:${target})` : 'MASTER(all)';
      }
    }
    r.sourceRows = rows.length;
    r.note = `source=${sourceLabel}`;
    const mapped: Array<typeof warehouseSchema.masterBarang.$inferInsert> = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (!hasAnyValue(row)) { r.skippedEmpty++; continue; }
      const m = mapMasterBarang(row);
      if (!m) { r.skippedEmpty++; continue; }
      const k = m.kodeBarang.toLowerCase();
      if (seen.has(k)) { r.deduped++; continue; }
      seen.add(k); mapped.push(m); r.mapped++;
    }
    if (fresh && mapped.length > 0) { log(`  [fresh] deleting ${target}.master_barang`); await db.delete(warehouseSchema.masterBarang); }
    for (const batch of chunk(mapped, BATCH_SIZE)) {
      if (!batch.length) continue;
      await db.insert(warehouseSchema.masterBarang).values(batch).onConflictDoUpdate({
        target: warehouseSchema.masterBarang.kodeBarang,
        set: {
          namaBarang: sql`excluded.nama_barang`,
          kategori: sql`excluded.kategori`,
          satuan: sql`excluded.satuan`,
          stokAwal: sql`excluded.stok_awal`,
          minStok: sql`excluded.min_stok`,
          hppSatuan: sql`excluded.hpp_satuan`,
          aktif: sql`excluded.aktif`,
          updatedAt: sql`now()`,
        },
      });
      r.inserted += batch.length;
    }
    reports.push(r);
    log(`  master_barang: source=${r.sourceRows} (${sourceLabel}) mapped=${r.mapped} upserted=${r.inserted} skipped=${r.skippedEmpty} deduped=${r.deduped}`);
  }

  // inbound_log (no unique constraint)
  await migrateLogTable({
    db, target, snapshot, fresh, reports,
    tableName: 'inbound_log',
    tabNames: ['Inbound_Log', 'inbound_log', 'Inbound'],
    table: warehouseSchema.inboundLog,
    mapper: mapInbound,
    fingerprintKeys: ['noDokumen','tanggal','supplier','kodeBarang','namaBarang','qtyDiterima','qtyLolosQc','qtyReject','statusQc','pic','catatan'],
  });

  // outbound_log
  await migrateLogTable({
    db, target, snapshot, fresh, reports,
    tableName: 'outbound_log',
    tabNames: ['Outbound_Log', 'outbound_log', 'Outbound'],
    table: warehouseSchema.outboundLog,
    mapper: mapOutbound,
    fingerprintKeys: ['noDo','tanggalOrder','tanggalPick','tanggalDispatch','tglAktualTiba','kodeOutlet','namaOutlet','kodeBarang','namaBarang','qty','status','ekspedisi','noResi','leadTimeHari','selisihHari','pic','catatan'],
  });

  // stock_opname
  await migrateLogTable({
    db, target, snapshot, fresh, reports,
    tableName: 'stock_opname',
    tabNames: ['Stock_Opname', 'stock_opname', 'Stok_Opname', 'Opname'],
    table: warehouseSchema.stockOpname,
    mapper: mapStockOpname,
    fingerprintKeys: ['periode','tanggalSo','kodeBarang','namaBarang','stokSistem','stokFisik','selisih','statusRekonsiliasi','alasanSelisih','pic'],
    includeRowIndexInFingerprint: true,
  });

  // pengajuan_order (unique no_po_supplier)
  {
    const r = emptyReport(target, 'pengajuan_order');
    const rows = getTab(snapshot, 'Pengajuan_Order', 'pengajuan_order', 'Pengajuan');
    r.sourceRows = rows.length;
    const mapped: Array<typeof warehouseSchema.pengajuanOrder.$inferInsert> = [];
    const seen = new Set<string>();
    for (const row of rows) {
      if (!hasAnyValue(row)) { r.skippedEmpty++; continue; }
      const m = mapPengajuanOrder(row);
      if (!m) { r.skippedEmpty++; continue; }
      const k = m.noPoSupplier.toLowerCase() + '|' + m.kodeBarang.toLowerCase();
      // schema unique is on no_po_supplier only; but a PO may have multiple items in sheet.
      // To avoid losing items, we need to handle this. We'll keep first per noPoSupplier? That would lose data.
      // Better: dedupe by (noPoSupplier,kodeBarang) in-memory; for DB conflict on noPoSupplier keep first and log.
      if (seen.has(k)) { r.deduped++; continue; }
      seen.add(k);
      mapped.push(m); r.mapped++;
    }
    // handle schema uniqueness on noPoSupplier: if multiple items share same noPoSupplier, only first can be upserted.
    // We'll group by noPoSupplier and merge: if multiple, keep separate rows by making noPoSupplier unique per item is NOT allowed.
    // Instead: detect collisions.
    const byNoPo = new Map<string, typeof mapped>();
    for (const m of mapped) {
      const k = m.noPoSupplier.toLowerCase();
      const arr = byNoPo.get(k) || [];
      arr.push(m);
      byNoPo.set(k, arr);
    }
    const finalRows: typeof mapped = [];
    for (const [k, arr] of byNoPo.entries()) {
      if (arr.length === 1) { finalRows.push(arr[0]); continue; }
      // multiple items for same PO number - schema only allows one row per noPoSupplier.
      // Merge by summing qty and joining item names; keep first as base.
      const base = { ...arr[0] };
      const names = arr.map((x) => x.namaBarang || x.kodeBarang).filter(Boolean);
      base.namaBarang = names.join(', ').slice(0, 255);
      base.kodeBarang = arr.map((x) => x.kodeBarang).join(',').slice(0, 100);
      const sumQty = arr.reduce((s, x) => s + Number(x.qtyOrder || 0), 0);
      const sumReal = arr.reduce((s, x) => s + Number(x.qtyTerealisasi || 0), 0);
      base.qtyOrder = String(sumQty);
      base.qtyTerealisasi = String(sumReal);
      base.catatan = [base.catatan, `[MERGED ${arr.length} items from same No_PO]`].filter(Boolean).join(' ');
      finalRows.push(base);
      warn(`  pengajuan_order: No_PO ${arr[0].noPoSupplier} has ${arr.length} items in sheet; merged into 1 row (schema unique on no_po_supplier).`);
    }

    if (fresh && finalRows.length > 0) { log(`  [fresh] deleting ${target}.pengajuan_order`); await db.delete(warehouseSchema.pengajuanOrder); }
    for (const batch of chunk(finalRows, BATCH_SIZE)) {
      if (!batch.length) continue;
      await db.insert(warehouseSchema.pengajuanOrder).values(batch).onConflictDoUpdate({
        target: warehouseSchema.pengajuanOrder.noPoSupplier,
        set: {
          tanggalPengajuan: sql`excluded.tanggal_pengajuan`,
          supplier: sql`excluded.supplier`,
          kodeBarang: sql`excluded.kode_barang`,
          namaBarang: sql`excluded.nama_barang`,
          qtyOrder: sql`excluded.qty_order`,
          qtyTerealisasi: sql`excluded.qty_teralisasi`,
          estimasiTiba: sql`excluded.estimasi_tiba`,
          status: sql`excluded.status`,
          catatan: sql`excluded.catatan`,
        },
      });
      r.inserted += batch.length;
    }
    reports.push(r);
    log(`  pengajuan_order: source=${r.sourceRows} mapped=${r.mapped} upserted=${r.inserted} skipped=${r.skippedEmpty} deduped=${r.deduped}`);
  }

  return reports;
}

async function migrateLogTable(opts: {
  db: any;
  target: string;
  snapshot: SpreadsheetSnapshot;
  fresh: boolean;
  reports: TableReport[];
  tableName: string;
  tabNames: string[];
  table: any;
  mapper: (row: Row) => any | null;
  fingerprintKeys: string[];
  includeRowIndexInFingerprint?: boolean;
}) {
  const { db, target, snapshot, fresh, reports, tableName, tabNames, table, mapper, fingerprintKeys, includeRowIndexInFingerprint } = opts;
  const r = emptyReport(target, tableName);
  const rows = getTab(snapshot, ...tabNames);
  r.sourceRows = rows.length;
  const mapped: Array<{ row: any; rowIndex: number }> = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!hasAnyValue(row)) { r.skippedEmpty++; continue; }
    const m = mapper(row);
    if (!m) { r.skippedEmpty++; continue; }
    mapped.push({ row: m, rowIndex: i }); r.mapped++;
  }

  const sourceFingerprint = (m: any, rowIndex: number) => {
    const base = rowFingerprint(m, fingerprintKeys);
    return includeRowIndexInFingerprint ? `${base}|row:${rowIndex}` : base;
  };

  if (fresh) {
    log(`  [fresh] deleting ${target}.${tableName}`);
    await db.delete(table);
    r.inserted = await insertRows(db, table, mapped.map((m) => m.row));
    reports.push(r);
    log(`  ${tableName}: source=${r.sourceRows} mapped=${r.mapped} inserted=${r.inserted} skipped=${r.skippedEmpty} (fresh)`);
    return;
  }

  // Non-fresh: dedupe by fingerprint against existing DB rows + within source
  const existing = await db.select().from(table);
  const existingFp = new Set<string>();
  for (const er of existing as any[]) {
    existingFp.add(rowFingerprint(er, fingerprintKeys));
  }

  const toInsert: any[] = [];
  const seenSource = new Set<string>();
  for (const item of mapped) {
    const fp = sourceFingerprint(item.row, item.rowIndex);
    if (seenSource.has(fp)) { r.deduped++; continue; }
    seenSource.add(fp);
    // When row index is part of the source fingerprint, we cannot reliably match DB rows (no row index stored),
    // so skip DB-fingerprint dedupe to avoid dropping legitimate duplicate-looking source rows.
    if (!includeRowIndexInFingerprint && existingFp.has(fp)) { r.deduped++; continue; }
    toInsert.push(item.row);
  }

  r.inserted = await insertRows(db, table, toInsert);
  reports.push(r);
  log(`  ${tableName}: source=${r.sourceRows} mapped=${r.mapped} inserted=${r.inserted} skipped=${r.skippedEmpty} deduped=${r.deduped}`);
}

function printReport(reports: TableReport[]) {
  console.log('\n[migrate] ==================== RINGKASAN MIGRASI ====================');
  const header = ['Target', 'Table', 'Source', 'Mapped', 'Inserted/Upserted', 'SkippedEmpty', 'Deduped', 'Note'];
  const rows = reports.map((r) => [r.target, r.table, String(r.sourceRows), String(r.mapped), String(r.inserted), String(r.skippedEmpty), String(r.deduped), r.note || '']);
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map((row) => row[i].length)));
  const fmt = (cols: string[]) => cols.map((c, i) => c.padEnd(widths[i])).join(' | ');
  console.log(fmt(header));
  console.log(widths.map((w) => '-'.repeat(w)).join('-+-'));
  for (const row of rows) console.log(fmt(row));
  console.log('[migrate] =============================================================\n');
}

async function main() {
  const file = argValue('file');
  const fresh = hasFlag('fresh');
  const targetArg = (argValue('target') || 'ALL').toUpperCase();
  const targets: Target[] = targetArg === 'ALL'
    ? ['MASTER', 'EPIC', 'GEA']
    : targetArg.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean) as Target[];

  for (const t of targets) {
    if (!['MASTER', 'EPIC', 'GEA'].includes(t)) throw new Error(`Invalid target: ${t}`);
  }

  if (fresh) {
    log('FRESH MODE: tabel target akan dibersihkan sebelum insert (scoped per target).');
  } else {
    log('UPSERT/DEDUPE MODE (idempotent). Gunakan --fresh untuk pembersihan total tabel log.');
  }

  let snapshotFile: Snapshot | null = null;
  if (file) snapshotFile = loadSnapshotFromFile(file);

  const snapshots: Partial<Record<Target, SpreadsheetSnapshot>> = {};
  for (const t of targets) {
    if (snapshotFile) {
      const ss = snapshotFile.spreadsheets?.[t];
      if (!ss) {
        warn(`No snapshot for ${t} in file; skipping.`);
        continue;
      }
      snapshots[t] = ss;
      log(`Loaded ${t} from file: ${(ss.tabsMeta || Object.keys(ss.tabs || {}).map(n=>({name:n}))).length} tabs`);
    } else {
      snapshots[t] = await loadSnapshotFromGas(t);
    }
  }

  // Ensure MASTER snapshot is available if needed for master_barang fallback
  let masterSnapshot = snapshots['MASTER'];
  if (!masterSnapshot && (targets.includes('EPIC') || targets.includes('GEA'))) {
    if (snapshotFile) {
      masterSnapshot = snapshotFile.spreadsheets?.['MASTER'];
    } else if (!targets.includes('MASTER')) {
      // We need MASTER for master_barang fallback. Fetch it.
      try {
        masterSnapshot = await loadSnapshotFromGas('MASTER');
      } catch (e: any) {
        warn(`Could not fetch MASTER snapshot for master_barang fallback: ${e?.message || e}`);
      }
    }
  }

  const allReports: TableReport[] = [];

  // 1. MASTER
  if (targets.includes('MASTER') && snapshots['MASTER']) {
    log('=== Migrating MASTER -> DB_MASTER ===');
    const r = await migrateMasterTarget(snapshots['MASTER'] as SpreadsheetSnapshot, fresh);
    allReports.push(...r);
  }

  // 2. EPIC
  if (targets.includes('EPIC') && snapshots['EPIC']) {
    log('=== Migrating EPIC -> DB_EPIC ===');
    const r = await migrateWarehouseTarget('EPIC', snapshots['EPIC'] as SpreadsheetSnapshot, masterSnapshot, fresh);
    allReports.push(...r);
  }

  // 3. GEA
  if (targets.includes('GEA') && snapshots['GEA']) {
    log('=== Migrating GEA -> DB_GEA ===');
    const r = await migrateWarehouseTarget('GEA', snapshots['GEA'] as SpreadsheetSnapshot, masterSnapshot, fresh);
    allReports.push(...r);
  }

  printReport(allReports);

  const totals = allReports.reduce((acc, r) => {
    acc.source += r.sourceRows; acc.mapped += r.mapped; acc.inserted += r.inserted; acc.skipped += r.skippedEmpty; acc.deduped += r.deduped;
    return acc;
  }, { source: 0, mapped: 0, inserted: 0, skipped: 0, deduped: 0 });
  log(`TOTAL: source=${totals.source} mapped=${totals.mapped} inserted/upserted=${totals.inserted} skippedEmpty=${totals.skipped} deduped=${totals.deduped}`);
  log('Done.');
}

main().catch((err) => {
  console.error('[migrate] FAILED:', err?.stack || err?.message || err);
  process.exit(1);
});
