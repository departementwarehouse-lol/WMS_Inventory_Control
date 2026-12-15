import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import { sql } from 'drizzle-orm';
import * as masterSchema from '../src/db/schema/master';
import * as warehouseSchema from '../src/db/schema/warehouse';

dotenv.config({ path: '.env.local' });

type Target = 'MASTER' | 'EPIC' | 'GEA';
type SpreadsheetSnapshot = {
  target?: string;
  tabs?: Record<string, Array<Record<string, string>>>;
  tabsMeta?: Array<{ name: string; headers: string[]; rowCount: number }>;
};

function argValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  for (const a of process.argv.slice(2)) if (a.startsWith(prefix)) return a.slice(prefix.length);
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) return process.argv[idx + 1];
  return undefined;
}
function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`[verify] Missing env "${name}".`);
  return v;
}
function normalizeText(v: unknown): string { return String(v ?? '').trim(); }
function normalizeHeaderKey(k: string): string { return normalizeText(k).toLowerCase().replace(/[^a-z0-9]+/g, ''); }
function hasAnyValue(row: Record<string, unknown>): boolean { return Object.values(row).some((v) => normalizeText(v) !== ''); }

function getField(row: Record<string, unknown>, ...keys: string[]): string {
  for (const k of keys) {
    if (Object.prototype.hasOwnProperty.call(row, k)) { const val = normalizeText(row[k]); if (val !== '') return val; }
  }
  const normMap = new Map<string, string>();
  for (const [rk, rv] of Object.entries(row)) { const nk = normalizeHeaderKey(rk); if (nk && !normMap.has(nk)) normMap.set(nk, normalizeText(rv)); }
  for (const k of keys) { const nk = normalizeHeaderKey(k); const v = normMap.get(nk); if (v) return v; }
  return '';
}

function getTab(snapshot: SpreadsheetSnapshot | undefined, ...names: string[]): Array<Record<string, unknown>> {
  if (!snapshot?.tabs) return [];
  const entries = Object.entries(snapshot.tabs);
  const norm = (s: string) => normalizeHeaderKey(s);
  for (const name of names) {
    const want = norm(name);
    for (const [tabName, rows] of entries) {
      if (norm(tabName) === want) return (rows || []) as Array<Record<string, unknown>>;
    }
  }
  return [];
}

function countNonEmpty(rows: Array<Record<string, unknown>>, keyFields: string[][]): number {
  // count rows that have any value and have at least the primary key field
  let n = 0;
  for (const row of rows) {
    if (!hasAnyValue(row)) continue;
    const hasKey = keyFields.some((candidates) => getField(row, ...candidates) !== '');
    if (hasKey) n++;
  }
  return n;
}

function countUnique(rows: Array<Record<string, unknown>>, keyFields: string[]): number {
  const s = new Set<string>();
  for (const row of rows) {
    if (!hasAnyValue(row)) continue;
    const v = getField(row, ...keyFields);
    if (!v) continue;
    s.add(v.toLowerCase());
  }
  return s.size;
}

async function loadSnapshotFromGas(target: Target): Promise<SpreadsheetSnapshot> {
  const url = requireEnv('GAS_WEBAPP_URL');
  const secret = requireEnv('MIGRATION_SECRET');
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'EXPORT_MIGRATION_SNAPSHOT', secret, target }),
    redirect: 'follow',
  });
  const text = await res.text();
  const json = JSON.parse(text);
  const payload = json?.data ?? json;
  if (json?.status === 'error') throw new Error(json.message || 'GAS error');
  const ss = payload?.spreadsheets?.[target];
  if (!ss || ss.error) throw new Error(`Snapshot ${target} missing/error: ${ss?.error || 'not found'}`);
  return ss as SpreadsheetSnapshot;
}

function loadSnapshotFromFile(filePath: string): { spreadsheets?: Record<string, SpreadsheetSnapshot> } {
  const abs = path.resolve(filePath);
  const json = JSON.parse(fs.readFileSync(abs, 'utf8'));
  if (json?.spreadsheets) return json;
  if (json && (json.MASTER || json.EPIC || json.GEA)) return { spreadsheets: json };
  if (json?.tabs && json?.target) return { spreadsheets: { [json.target]: json } };
  return json;
}

type Result = { target: string; table: string; sourceCount: number | string; dbCount: number | string; status: string; note?: string };

async function countDb(db: any, table: any): Promise<number> {
  const rows = await db.select({ c: sql<number>`count(*)::int` }).from(table);
  return Number(rows[0]?.c ?? 0);
}

async function main() {
  const file = argValue('file');
  const targetArg = (argValue('target') || 'ALL').toUpperCase();
  const targets: Target[] = targetArg === 'ALL' ? ['MASTER', 'EPIC', 'GEA'] : targetArg.split(',').map(s => s.trim().toUpperCase()) as Target[];

  let fileSnap: { spreadsheets?: Record<string, SpreadsheetSnapshot> } | null = null;
  if (file) fileSnap = loadSnapshotFromFile(file);

  const snapshots: Partial<Record<Target, SpreadsheetSnapshot>> = {};
  for (const t of targets) {
    if (fileSnap) {
      const ss = fileSnap.spreadsheets?.[t];
      if (ss) snapshots[t] = ss;
      else console.warn(`[verify] No ${t} snapshot in file`);
    } else {
      snapshots[t] = await loadSnapshotFromGas(t);
      console.log(`[verify] Loaded ${t} snapshot`);
    }
  }

  const results: Result[] = [];

  if (targets.includes('MASTER') && snapshots['MASTER']) {
    const ss = snapshots['MASTER']!;
    const db = drizzle(neon(requireEnv('DATABASE_URL_MASTER')), { schema: masterSchema });

    const usersRows = getTab(ss, 'Daftar_Pengguna', 'Users', 'User');
    results.push({ target: 'MASTER', table: 'users', sourceCount: countNonEmpty(usersRows, [['Username','username']]), dbCount: await countDb(db, masterSchema.users), status: '' });

    const outletRows = getTab(ss, 'Master_Outlet', 'master_outlet');
    results.push({ target: 'MASTER', table: 'master_outlet', sourceCount: countNonEmpty(outletRows, [['Kode_Outlet','kode_outlet','ID_Outlet'], ['Nama_Outlet','nama_outlet']]), dbCount: await countDb(db, masterSchema.masterOutlet), status: '' });

    const ltRows = getTab(ss, 'Lead_Time_Outlet', 'lead_time_outlet', 'LeadTime_Outlet');
    results.push({ target: 'MASTER', table: 'lead_time_outlet', sourceCount: countNonEmpty(ltRows, [['Kode_Outlet','kode_outlet'], ['Nama_Outlet','nama_outlet']]), dbCount: await countDb(db, masterSchema.leadTimeOutlet), status: '' });

    const hrRows = getTab(ss, 'HR_Watchlist_Cabang', 'HR_Watchlist', 'hr_watchlist');
    results.push({ target: 'MASTER', table: 'hr_watchlist', sourceCount: countNonEmpty(hrRows, [['Kode_Outlet','kode_outlet','ID_Watchlist'], ['Nama_Outlet_Resmi','Nama_Outlet']]), dbCount: await countDb(db, masterSchema.hrWatchlist), status: '' });

    const cfgRows = getTab(ss, 'App_Config', 'app_config', 'Config', 'AppConfig');
    results.push({ target: 'MASTER', table: 'app_config', sourceCount: countNonEmpty(cfgRows, [['Key','key','Config_Key']]), dbCount: await countDb(db, masterSchema.appConfig), status: '' });
  }

  for (const t of ['EPIC', 'GEA'] as const) {
    if (!targets.includes(t) || !snapshots[t]) continue;
    const ss = snapshots[t]!;
    const envName = t === 'EPIC' ? 'DATABASE_URL_EPIC' : 'DATABASE_URL_GEA';
    const db = drizzle(neon(requireEnv(envName)), { schema: warehouseSchema });

    // master_barang: may come from warehouse tab or MASTER
    let mbRows = getTab(ss, 'Master_Barang', 'master_barang', 'Barang');
    let mbNote = `source=${t}`;
    if (mbRows.length === 0 && snapshots['MASTER']) {
      const mRows = getTab(snapshots['MASTER'], 'Master_Barang', 'master_barang');
      const hasEntitas = mRows.some((row) => getField(row, 'Entitas', 'entitas') !== '');
      mbRows = hasEntitas ? mRows.filter((row) => getField(row, 'Entitas', 'entitas').toUpperCase().includes(t)) : mRows;
      mbNote = hasEntitas ? `source=MASTER(filtered:${t})` : 'source=MASTER(all)';
    }
    results.push({ target: t, table: 'master_barang', sourceCount: countNonEmpty(mbRows, [['Kode_Barang','Kode_SKU','kode_barang']]), dbCount: await countDb(db, warehouseSchema.masterBarang), status: '', note: mbNote });


    const inboundRows = getTab(ss, 'Inbound_Log', 'inbound_log', 'Inbound');
    results.push({ target: t, table: 'inbound_log', sourceCount: countNonEmpty(inboundRows, [['No_Dokumen','ID_Inbound','no_dokumen'], ['Kode_Barang','Kode_SKU','kode_barang']]), dbCount: await countDb(db, warehouseSchema.inboundLog), status: '' });

    const outboundRows = getTab(ss, 'Outbound_Log', 'outbound_log', 'Outbound');
    results.push({ target: t, table: 'outbound_log', sourceCount: countNonEmpty(outboundRows, [['No_DO','ID_Outbound','no_do'], ['Kode_Barang','Kode_SKU','kode_barang']]), dbCount: await countDb(db, warehouseSchema.outboundLog), status: '' });

    // unique No_DO check
    const srcUniqueDo = countUnique(outboundRows, ['No_DO', 'ID_Outbound', 'no_do']);
    const dbUniqueDoRows = await db.select({ c: sql<number>`count(distinct ${warehouseSchema.outboundLog.noDo})::int` }).from(warehouseSchema.outboundLog);
    const dbUniqueDo = Number(dbUniqueDoRows[0]?.c ?? 0);
    results.push({ target: t, table: 'outbound_log (UNIQUE No_DO)', sourceCount: srcUniqueDo, dbCount: dbUniqueDo, status: '', note: 'unique No_DO count' });

    const soRows = getTab(ss, 'Stock_Opname', 'stock_opname', 'Stok_Opname', 'Opname');
    results.push({ target: t, table: 'stock_opname', sourceCount: countNonEmpty(soRows, [['Kode_Barang','Kode_SKU','kode_barang']]), dbCount: await countDb(db, warehouseSchema.stockOpname), status: '' });

    const poRows = getTab(ss, 'Pengajuan_Order', 'pengajuan_order', 'Pengajuan');
    // source unique by no_po_supplier (schema unique)
    const srcPoUnique = countUnique(poRows, ['No_PO_Supplier', 'No_Surat', 'no_po_supplier']);
    results.push({ target: t, table: 'pengajuan_order (unique No_PO)', sourceCount: srcPoUnique, dbCount: await countDb(db, warehouseSchema.pengajuanOrder), status: '', note: 'schema unique on no_po_supplier; multi-item POs merged' });
  }

  // compute status
  for (const r of results) {
    const s = typeof r.sourceCount === 'number' ? r.sourceCount : Number(r.sourceCount);
    const d = typeof r.dbCount === 'number' ? r.dbCount : Number(r.dbCount);
    if (Number.isNaN(s) || Number.isNaN(d)) r.status = 'UNKNOWN';
    else if (s === d) r.status = 'MATCH';
    else r.status = 'DIFF';
  }

  // print table
  const header = ['Target', 'Table', 'Source', 'DB', 'Status', 'Note'];
  const rows = results.map(r => [r.target, r.table, String(r.sourceCount), String(r.dbCount), r.status, r.note || '']);
  const widths = header.map((h, i) => Math.max(h.length, ...rows.map(row => row[i].length)));
  const fmt = (cols: string[]) => cols.map((c, i) => c.padEnd(widths[i])).join(' | ');
  console.log('\n[verify] ================== LAPORAN VERIFIKASI MIGRASI ==================');
  console.log(fmt(header));
  console.log(widths.map(w => '-'.repeat(w)).join('-+-'));
  for (const row of rows) console.log(fmt(row));
  console.log('[verify] ===============================================================\n');

  const diffs = results.filter(r => r.status === 'DIFF');
  const matches = results.filter(r => r.status === 'MATCH');
  console.log(`[verify] MATCH=${matches.length} DIFF=${diffs.length} TOTAL=${results.length}`);
  if (diffs.length > 0) {
    console.log('[verify] Ada perbedaan. Periksa mapping/duplikasi sumber atau jalankan ulang dengan --fresh untuk tabel log.');
    process.exitCode = 2;
  } else {
    console.log('[verify] Semua jumlah cocok.');
  }
}

main().catch((err) => {
  console.error('[verify] FAILED:', err?.stack || err?.message || err);
  process.exit(1);
});
