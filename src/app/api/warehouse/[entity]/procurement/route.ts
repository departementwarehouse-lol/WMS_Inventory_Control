import { and, desc, eq, gte, ilike, inArray, lte, ne, or, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { inboundLog, masterBarang, pengajuanOrder, pengajuanOrderItems } from '@/db/schema/warehouse';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso } from '@/lib/warehouse';
import { canManageUsers } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';
import { formatDocumentNumber } from '@/lib/company-profile';
import type { WarehouseEntity } from '@/lib/entity';

function toNum(v: unknown): number { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? n : 0; }
function toIntOrNull(v: unknown): number | null { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? Math.trunc(n) : null; }
function round2(n: number) { return Math.round((n + Number.EPSILON) * 100) / 100; }
function clamp(n: number, min: number, max: number) { return Math.min(max, Math.max(min, n)); }

const ALLOWED_STATUS = ['PENDING_APPROVAL','APPROVED','REJECTED','ON_PROGRESS','PARTIAL','COMPLETED','CANCELLED'] as const;
type ProcurementStatus = (typeof ALLOWED_STATUS)[number];
function normalizeStatus(value: unknown): ProcurementStatus | null { const s = String(value ?? '').trim().toUpperCase(); return (ALLOWED_STATUS as readonly string[]).includes(s) ? (s as ProcurementStatus) : null; }
function roleUpper(role: unknown): string { return String(role ?? '').trim().toUpperCase(); }
function canCreateProcurement(role: unknown): boolean { return ['STAFF','FINANCE','SPV','SUPERVISOR','HOD','SUPER_ADMIN'].includes(roleUpper(role)); }
function isViewer(role: unknown): boolean { return roleUpper(role) === 'VIEWER'; }
function normalizeJenisDokumen(value: unknown): 'TANPA_KESEPAKATAN' | 'DENGAN_KESEPAKATAN' { const s = String(value ?? '').trim().toUpperCase(); return s === 'DENGAN_KESEPAKATAN' ? 'DENGAN_KESEPAKATAN' : 'TANPA_KESEPAKATAN'; }

type ProcurementMeta = {
  v: 1;
  pihakPertamaNama?: string;
  pihakPertamaJabatan?: string;
  persenDp?: number;
  nominalDp?: number;
  tanggalJatuhTempo?: string | null;
  catatanTambahan?: string;
  ttdPihakPertama?: string;
  ttdPihakKedua?: string;
};

function parseMeta(raw: unknown): ProcurementMeta {
  if (typeof raw !== 'string' || !raw.trim()) return { v: 1 };
  const s = raw.trim();
  if (!s.startsWith('{')) return { v: 1, catatanTambahan: raw };
  try {
    const obj = JSON.parse(s) as Record<string, unknown>;
    if (!obj || typeof obj !== 'object') return { v: 1, catatanTambahan: raw };
    return {
      v: 1,
      pihakPertamaNama: typeof obj.pihakPertamaNama === 'string' ? obj.pihakPertamaNama : undefined,
      pihakPertamaJabatan: typeof obj.pihakPertamaJabatan === 'string' ? obj.pihakPertamaJabatan : undefined,
      persenDp: typeof obj.persenDp === 'number' && Number.isFinite(obj.persenDp) ? obj.persenDp : undefined,
      nominalDp: typeof obj.nominalDp === 'number' && Number.isFinite(obj.nominalDp) ? obj.nominalDp : undefined,
      tanggalJatuhTempo: typeof obj.tanggalJatuhTempo === 'string' ? obj.tanggalJatuhTempo : (obj.tanggalJatuhTempo === null ? null : undefined),
      catatanTambahan: typeof obj.catatanTambahan === 'string' ? obj.catatanTambahan : undefined,
      ttdPihakPertama: typeof obj.ttdPihakPertama === 'string' ? obj.ttdPihakPertama : undefined,
      ttdPihakKedua: typeof obj.ttdPihakKedua === 'string' ? obj.ttdPihakKedua : undefined,
    };
  } catch {
    return { v: 1, catatanTambahan: raw };
  }
}

function buildMeta(input: {
  pihakPertamaNama: string;
  pihakPertamaJabatan: string;
  persenDp: number;
  nominalDp: number;
  tanggalJatuhTempo: string | null;
  catatanTambahan: string | null;
  ttdPihakPertama?: string | null;
  ttdPihakKedua?: string | null;
}): string {
  const meta: ProcurementMeta = {
    v: 1,
    pihakPertamaNama: input.pihakPertamaNama,
    pihakPertamaJabatan: input.pihakPertamaJabatan,
    persenDp: round2(input.persenDp),
    nominalDp: round2(input.nominalDp),
    tanggalJatuhTempo: input.tanggalJatuhTempo,
  };
  if (input.catatanTambahan) meta.catatanTambahan = input.catatanTambahan;
  if (input.ttdPihakPertama) meta.ttdPihakPertama = input.ttdPihakPertama;
  if (input.ttdPihakKedua) meta.ttdPihakKedua = input.ttdPihakKedua;
  return JSON.stringify(meta);
}

type SignatureParseResult = { ok: true; value: string | null } | { ok: false; error: string };

function parseSignatureDataUrl(value: unknown, label: string): SignatureParseResult {
  const raw = String(value ?? '').trim();
  if (!raw) return { ok: true, value: null };
  const match = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(raw);
  if (!match) return { ok: false, error: `Tanda tangan ${label} harus berupa PNG base64 yang valid.` };
  const base64 = match[1];
  const padding = (base64.match(/=+$/) || [''])[0].length;
  const bytes = Math.floor((base64.length * 3) / 4) - padding;
  if (bytes > 300 * 1024) return { ok: false, error: `Ukuran tanda tangan ${label} maksimal 300 KB.` };
  return { ok: true, value: raw };
}

function buildMetaFromExisting(existing: any, overrides?: { ttdPihakPertama?: string | null; ttdPihakKedua?: string | null }): string {
  const meta = parseMeta(existing.catatanKesepakatan);
  const jenis = normalizeJenisDokumen(existing.jenisDokumen);
  const totalNilai = toNum(existing.totalNilai);
  const nominalDp = toNum(existing.dpNominal);
  const persenDp = typeof meta.persenDp === 'number' ? meta.persenDp : (totalNilai > 0 ? round2((nominalDp / totalNilai) * 100) : (jenis === 'DENGAN_KESEPAKATAN' ? 50 : 0));
  const lama = existing.lamaPengerjaanHari === null || existing.lamaPengerjaanHari === undefined ? null : Number(existing.lamaPengerjaanHari);
  const tanggalJatuhTempo = meta.tanggalJatuhTempo !== undefined ? meta.tanggalJatuhTempo : (lama !== null ? addDaysIso(String(existing.tanggalPengajuan || ''), lama) : null);
  return buildMeta({
    pihakPertamaNama: meta.pihakPertamaNama ?? '',
    pihakPertamaJabatan: meta.pihakPertamaJabatan ?? '',
    persenDp,
    nominalDp,
    tanggalJatuhTempo,
    catatanTambahan: meta.catatanTambahan ?? null,
    ttdPihakPertama: overrides && overrides.ttdPihakPertama !== undefined ? overrides.ttdPihakPertama : (meta.ttdPihakPertama ?? null),
    ttdPihakKedua: overrides && overrides.ttdPihakKedua !== undefined ? overrides.ttdPihakKedua : (meta.ttdPihakKedua ?? null),
  });
}

function addDaysIso(dateIso: string, days: number): string | null {
  const m = String(dateIso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (!Number.isFinite(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + Math.trunc(days));
  const y = d.getUTCFullYear();
  const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${day}`;
}

function monthRange(month: string): { start: string; end: string } | null {
  const m = String(month || '').trim().match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) return null;
  const start = `${m[1]}-${m[2]}-01`;
  const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  const end = `${m[1]}-${m[2]}-${String(lastDay).padStart(2, '0')}`;
  return { start, end };
}

const headerFields = {
  id: pengajuanOrder.id,
  noPoSupplier: pengajuanOrder.noPoSupplier,
  tanggalPengajuan: pengajuanOrder.tanggalPengajuan,
  supplier: pengajuanOrder.supplier,
  kodeBarang: pengajuanOrder.kodeBarang,
  namaBarang: pengajuanOrder.namaBarang,
  qtyOrder: pengajuanOrder.qtyOrder,
  qtyTerealisasi: pengajuanOrder.qtyTerealisasi,
  estimasiTiba: pengajuanOrder.estimasiTiba,
  perihal: pengajuanOrder.perihal,
  hargaSatuan: pengajuanOrder.hargaSatuan,
  totalNilai: pengajuanOrder.totalNilai,
  status: pengajuanOrder.status,
  approvedBy: pengajuanOrder.approvedBy,
  approvedAt: pengajuanOrder.approvedAt,
  alasanTolak: pengajuanOrder.alasanTolak,
  jenisDokumen: pengajuanOrder.jenisDokumen,
  pihakKeduaNama: pengajuanOrder.pihakKeduaNama,
  pihakKeduaJabatan: pengajuanOrder.pihakKeduaJabatan,
  dpNominal: pengajuanOrder.dpNominal,
  lamaPengerjaanHari: pengajuanOrder.lamaPengerjaanHari,
  dendaPerUnit: pengajuanOrder.dendaPerUnit,
  catatanKesepakatan: pengajuanOrder.catatanKesepakatan,
  linkDrivePdf: pengajuanOrder.linkDrivePdf,
  catatan: pengajuanOrder.catatan,
};

function mapItem(r: any) {
  return { id: r.id, pengajuanId: r.pengajuanId, kodeBarang: r.kodeBarang, namaBarang: r.namaBarang ?? null, qtyOrder: toNum(r.qtyOrder), qtyTerealisasi: toNum(r.qtyTerealisasi), hargaSatuan: toNum(r.hargaSatuan), totalNilai: toNum(r.totalNilai) };
}
function mapHeader(r: any, items: any[]) {
  const mappedItems = items.length > 0 ? items.map(mapItem) : [{ id: 0, pengajuanId: r.id, kodeBarang: r.kodeBarang, namaBarang: r.namaBarang ?? null, qtyOrder: toNum(r.qtyOrder), qtyTerealisasi: toNum(r.qtyTerealisasi), hargaSatuan: toNum(r.hargaSatuan), totalNilai: toNum(r.totalNilai) }];
  const totalQty = mappedItems.reduce((a, it) => a + toNum(it.qtyOrder), 0);
  const totalNilai = mappedItems.reduce((a, it) => a + toNum(it.totalNilai), 0);
  const totalReal = mappedItems.reduce((a, it) => a + toNum(it.qtyTerealisasi), 0);
  const meta = parseMeta(r.catatanKesepakatan);
  const jenisDokumen = normalizeJenisDokumen(r.jenisDokumen);
  const lamaPengerjaanHari = r.lamaPengerjaanHari === null || r.lamaPengerjaanHari === undefined ? null : Number(r.lamaPengerjaanHari);
  const nominalDp = round2(toNum(r.dpNominal));
  const persenDp = typeof meta.persenDp === 'number'
    ? round2(meta.persenDp)
    : (totalNilai > 0 ? round2((nominalDp / totalNilai) * 100) : (jenisDokumen === 'DENGAN_KESEPAKATAN' ? 50 : 0));
  const tanggalJatuhTempo = meta.tanggalJatuhTempo !== undefined
    ? meta.tanggalJatuhTempo
    : (lamaPengerjaanHari !== null ? addDaysIso(String(r.tanggalPengajuan || ''), lamaPengerjaanHari) : null);

  return {
    id: r.id, noPoSupplier: r.noPoSupplier, tanggalPengajuan: r.tanggalPengajuan, supplier: r.supplier ?? null,
    kodeBarang: r.kodeBarang, namaBarang: r.namaBarang ?? null,
    qtyOrder: toNum(r.qtyOrder) || totalQty, qtyTerealisasi: toNum(r.qtyTerealisasi) || totalReal,
    estimasiTiba: r.estimasiTiba ?? null, perihal: r.perihal ?? null,
    hargaSatuan: toNum(r.hargaSatuan), totalNilai: toNum(r.totalNilai) || totalNilai,
    status: r.status, approvedBy: r.approvedBy ?? null, approvedAt: r.approvedAt ? new Date(r.approvedAt).toISOString() : null, alasanTolak: r.alasanTolak ?? null,
    jenisDokumen, pihakKeduaNama: r.pihakKeduaNama ?? null, pihakKeduaJabatan: r.pihakKeduaJabatan ?? null,
    dpNominal: nominalDp, lamaPengerjaanHari,
    dendaPerUnit: toNum(r.dendaPerUnit), catatanKesepakatan: r.catatanKesepakatan ?? null, linkDrivePdf: r.linkDrivePdf ?? null, catatan: r.catatan ?? null,
    pihakPertamaNama: meta.pihakPertamaNama ?? null,
    pihakPertamaJabatan: meta.pihakPertamaJabatan ?? null,
    persenDp,
    tanggalJatuhTempo,
    ttdPihakPertama: meta.ttdPihakPertama ?? null,
    ttdPihakKedua: meta.ttdPihakKedua ?? null,
    catatanTambahan: meta.catatanTambahan ?? null,
    items: mappedItems, itemCount: mappedItems.length, totalQty,
  };
}

async function generateNoPo(db: any, entity: WarehouseEntity, tanggalPengajuan: string, jenisDokumen: string): Promise<string> {
  // Format nomor: XX/GEA-SK/WRH/BULAN_ROMAWI/TAHUN (dsb) dan berurutan per tahun, entitas, dan jenis dokumen (SK/PR).
  // DB ini sudah per-entitas; pengurutan dihitung per tahun + jenis dokumen di dalam entity DB ini.
  const year = (tanggalPengajuan.match(/^(\d{4})-/)?.[1]) || String(new Date().getFullYear());
  const start = `${year}-01-01`; const end = `${year}-12-31`;
  const countRows = await db.select({ c: sql<number>`count(*)::int` }).from(pengajuanOrder).where(and(gte(pengajuanOrder.tanggalPengajuan, start), lte(pengajuanOrder.tanggalPengajuan, end), eq(pengajuanOrder.jenisDokumen, jenisDokumen)));
  let seq = toNum((countRows as any)?.[0]?.c) + 1;
  for (let i = 0; i < 30; i++) {
    const candidate = formatDocumentNumber(entity, seq + i, tanggalPengajuan, jenisDokumen);
    const exists = await db.select({ id: pengajuanOrder.id }).from(pengajuanOrder).where(eq(pengajuanOrder.noPoSupplier, candidate)).limit(1);
    if (!exists[0]) return candidate;
  }
  return formatDocumentNumber(entity, seq + (Date.now() % 1000), tanggalPengajuan, jenisDokumen);
}

export async function GET(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam); if (!ctx.ok) return ctx.response; const { db, entity } = ctx;
    const url = new URL(request.url); const q = (url.searchParams.get('q') || '').trim(); const statusFilter = normalizeStatus(url.searchParams.get('status'));
    const month = (url.searchParams.get('month') || '').trim();
    const limit = Math.min(300, Math.max(1, Number(url.searchParams.get('limit') || 200)));
    const conditions = [] as any[]; if (statusFilter) conditions.push(eq(pengajuanOrder.status, statusFilter));
    const mr = monthRange(month);
    if (mr) {
      // PENDING_APPROVAL tetap tampil meskipun ada filter bulan.
      conditions.push(or(eq(pengajuanOrder.status, 'PENDING_APPROVAL'), and(gte(pengajuanOrder.tanggalPengajuan, mr.start), lte(pengajuanOrder.tanggalPengajuan, mr.end))));
    }
    if (q) { const like = `%${q}%`; conditions.push(or(ilike(pengajuanOrder.noPoSupplier, like), ilike(pengajuanOrder.supplier, like), ilike(pengajuanOrder.kodeBarang, like), ilike(pengajuanOrder.namaBarang, like), ilike(pengajuanOrder.perihal, like))); }
    const whereClause = conditions.length === 0 ? undefined : and(...conditions);
    const rows = await db.select(headerFields).from(pengajuanOrder).where(whereClause).orderBy(desc(pengajuanOrder.tanggalPengajuan), desc(pengajuanOrder.id)).limit(limit);
    const ids = rows.map((r: any) => r.id);
    let itemRows: any[] = []; if (ids.length > 0) itemRows = await db.select().from(pengajuanOrderItems).where(inArray(pengajuanOrderItems.pengajuanId, ids));
    const itemsByPo = new Map<number, any[]>(); for (const it of itemRows) { const arr = itemsByPo.get(it.pengajuanId) || []; arr.push(it); itemsByPo.set(it.pengajuanId, arr); }
    return NextResponse.json({ ok: true, entity, filters: { q, status: statusFilter, month: mr ? month : null }, rows: rows.map((r: any) => mapHeader(r, itemsByPo.get(r.id) || [])) });
  } catch (error) { const message = error instanceof Error ? error.message : 'Unknown error'; console.error('[procurement] GET failed:', error); return NextResponse.json({ ok: false, error: 'Gagal memuat data pengajuan order.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 }); }
}

export async function POST(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam); if (!ctx.ok) return ctx.response; const { db, entity, session } = ctx;
    if (!canCreateProcurement(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat membuat pengajuan order.', 403);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null; if (!body) return jsonError('Body JSON tidak valid.');

    const jenisDokumen = normalizeJenisDokumen(body.jenisDokumen);
    const tanggalPengajuan = normalizeDateToWitaIso(body.tanggalPengajuan) || getTodayWitaIso();
    let noPoSupplier = String(body.noPoSupplier ?? '').trim();
    const supplier = String(body.supplier ?? '').trim();
    const perihal = String(body.perihal ?? '').trim() || null;
    const estimasiTiba = normalizeDateToWitaIso(body.estimasiTiba);
    const catatan = String(body.catatan ?? '').trim() || null;

    const pihakPertamaNama = String(body.pihakPertamaNama ?? '').trim();
    const pihakPertamaJabatan = String(body.pihakPertamaJabatan ?? '').trim();
    const pihakKeduaNamaRaw = String(body.pihakKeduaNama ?? '').trim();
    const pihakKeduaJabatanRaw = String(body.pihakKeduaJabatan ?? '').trim();
    const pihakKeduaNama = jenisDokumen === 'DENGAN_KESEPAKATAN' ? (pihakKeduaNamaRaw || null) : (pihakKeduaNamaRaw || '-');
    const pihakKeduaJabatan = jenisDokumen === 'DENGAN_KESEPAKATAN' ? (pihakKeduaJabatanRaw || null) : (pihakKeduaJabatanRaw || '-');

    if (jenisDokumen === 'DENGAN_KESEPAKATAN' && !pihakKeduaNama) return jsonError('Nama pihak kedua wajib diisi untuk dokumen dengan kesepakatan.');

    const persenDpRaw = body.persenDp !== undefined && body.persenDp !== null && body.persenDp !== '' ? Number(body.persenDp) : NaN;
    const persenDp = Number.isFinite(persenDpRaw)
      ? clamp(round2(persenDpRaw), 0, 100)
      : (jenisDokumen === 'DENGAN_KESEPAKATAN' ? 50 : 0);
    const lamaRaw = body.lamaPengerjaanHari;
    let lamaPengerjaanHari: number;
    if (lamaRaw === undefined || lamaRaw === null || lamaRaw === '') {
      lamaPengerjaanHari = jenisDokumen === 'DENGAN_KESEPAKATAN' ? 21 : 0;
    } else {
      const n = toIntOrNull(lamaRaw);
      if (n === null || n < 0) return jsonError('lamaPengerjaanHari tidak valid (harus >= 0).');
      lamaPengerjaanHari = n;
    }

    const dendaPerUnit = round2(Math.max(0, normalizeNumber(body.dendaPerUnit, 0)));
    const catatanTambahan = String(body.catatanKesepakatan ?? body.catatanTambahan ?? '').trim() || null;
    const linkDrivePdf = String(body.linkDrivePdf ?? '').trim() || null;
    const ttdPihakPertamaResult = parseSignatureDataUrl(body.ttdPihakPertama, 'pihak pertama');
    if (!ttdPihakPertamaResult.ok) return jsonError(ttdPihakPertamaResult.error);
    const ttdPihakKeduaResult = parseSignatureDataUrl(body.ttdPihakKedua, 'pihak kedua');
    if (!ttdPihakKeduaResult.ok) return jsonError(ttdPihakKeduaResult.error);

    const rawItems = Array.isArray(body.items) ? body.items : null;
    const normalizedItems: Array<{ kodeBarang: string; namaBarang?: string; qtyOrder: number; hargaSatuan: number }> = [];
    if (rawItems && rawItems.length > 0) {
      for (let i = 0; i < rawItems.length; i++) {
        const it = (rawItems[i] ?? {}) as Record<string, unknown>;
        const kodeBarang = String(it.kodeBarang ?? '').trim();
        const qtyOrder = normalizeNumber(it.qtyOrder, NaN);
        const hargaSatuan = round2(Math.max(0, normalizeNumber(it.hargaSatuan, 0)));
        if (!kodeBarang) return jsonError(`Item #${i + 1}: kodeBarang wajib diisi.`);
        if (!Number.isFinite(qtyOrder) || qtyOrder <= 0) return jsonError(`Item #${i + 1}: qtyOrder harus lebih dari 0.`);
        normalizedItems.push({ kodeBarang, namaBarang: String(it.namaBarang ?? '').trim() || undefined, qtyOrder, hargaSatuan });
      }
    } else {
      const kodeBarang = String(body.kodeBarang ?? '').trim(); const qtyOrder = normalizeNumber(body.qtyOrder, NaN); const hargaSatuan = round2(Math.max(0, normalizeNumber(body.hargaSatuan, 0)));
      if (!kodeBarang) return jsonError('kodeBarang wajib diisi.'); if (!Number.isFinite(qtyOrder) || qtyOrder <= 0) return jsonError('qtyOrder harus lebih dari 0.');
      normalizedItems.push({ kodeBarang, namaBarang: String(body.namaBarang ?? '').trim() || undefined, qtyOrder, hargaSatuan });
    }
    if (normalizedItems.length === 0) return jsonError('Minimal 1 item pengajuan.');
    if (normalizedItems.length > 200) return jsonError('Maksimal 200 item per dokumen.');

    const codes = Array.from(new Set(normalizedItems.map((i) => i.kodeBarang)));
    const skuRows = await db.select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang }).from(masterBarang).where(inArray(masterBarang.kodeBarang, codes));
    const skuMap = new Map(skuRows.map((r: any) => [r.kodeBarang, r.namaBarang]));
    for (const c of codes) { if (!skuMap.has(c)) return jsonError(`SKU ${c} tidak ditemukan.`, 404); }

    const prepared = normalizedItems.map((it) => ({ ...it, namaBarang: it.namaBarang || skuMap.get(it.kodeBarang) || it.kodeBarang, totalNilai: round2(it.qtyOrder * it.hargaSatuan) }));
    const totalQty = round2(prepared.reduce((a, it) => a + it.qtyOrder, 0));
    const totalNilai = round2(prepared.reduce((a, it) => a + it.totalNilai, 0));
    const nominalDp = Math.round(totalNilai * persenDp / 100);
    const tanggalJatuhTempo = addDaysIso(tanggalPengajuan, lamaPengerjaanHari);
    const catatanKesepakatan = buildMeta({
      pihakPertamaNama,
      pihakPertamaJabatan,
      persenDp,
      nominalDp,
      tanggalJatuhTempo,
      catatanTambahan,
      ttdPihakPertama: ttdPihakPertamaResult.value,
      ttdPihakKedua: ttdPihakKeduaResult.value,
    });

    if (!noPoSupplier) noPoSupplier = await generateNoPo(db, entity, tanggalPengajuan, jenisDokumen);

    const inserted = await db.insert(pengajuanOrder).values({
      noPoSupplier, tanggalPengajuan, supplier: supplier || null,
      kodeBarang: prepared[0].kodeBarang, namaBarang: prepared[0].namaBarang,
      qtyOrder: String(totalQty), qtyTerealisasi: '0', estimasiTiba, perihal,
      hargaSatuan: String(prepared[0].hargaSatuan), totalNilai: String(totalNilai),
      status: 'PENDING_APPROVAL', jenisDokumen, pihakKeduaNama, pihakKeduaJabatan,
      dpNominal: String(nominalDp), lamaPengerjaanHari, dendaPerUnit: String(dendaPerUnit), catatanKesepakatan, linkDrivePdf, catatan,
    }).returning(headerFields);
    const row = inserted[0]; if (!row) return jsonError('Gagal membuat pengajuan order.', 500);

    const insertedItems: any[] = [];
    for (const it of prepared) {
      const ins = await db.insert(pengajuanOrderItems).values({ pengajuanId: row.id, kodeBarang: it.kodeBarang, namaBarang: it.namaBarang, qtyOrder: String(it.qtyOrder), qtyTerealisasi: '0', hargaSatuan: String(it.hargaSatuan), totalNilai: String(it.totalNilai) }).returning();
      if (ins[0]) insertedItems.push(ins[0]);
    }
    return NextResponse.json({ ok: true, entity, row: mapHeader(row, insertedItems) }, { status: 201 });
  } catch (error) { const message = error instanceof Error ? error.message : 'Unknown error'; console.error('[procurement] POST failed:', error); return NextResponse.json({ ok: false, error: 'Gagal menyimpan pengajuan order.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 }); }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam); if (!ctx.ok) return ctx.response; const { db, entity, session } = ctx;
    if (isViewer(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat mengubah pengajuan order.', 403);
    const body = await request.json().catch(() => null) as Record<string, unknown> | null; if (!body) return jsonError('Body JSON tidak valid.');
    const id = Number(body.id); if (!Number.isFinite(id)) return jsonError('id wajib diisi.');
    const existingRows = await db.select().from(pengajuanOrder).where(eq(pengajuanOrder.id, id)).limit(1); const existing = existingRows[0];
    if (!existing) return jsonError('Pengajuan order tidak ditemukan.', 404);

    const action = String(body.action ?? '').trim().toLowerCase(); const actor = session.namaLengkap || session.username; const now = new Date();
    if (action === 'approve' || action === 'reject' || action === 'cancel') {
      if (!canManageUsers(session.role)) return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD/SUPER_ADMIN yang dapat melakukan approval/pembatalan PO.', 403);
      if (action === 'approve') {
        if (existing.status !== 'PENDING_APPROVAL') return jsonError('Hanya PO dengan status PENDING_APPROVAL yang dapat disetujui.');
        const items = await db.select().from(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, id));
        const lineItems: Array<{ id: number | null; kodeBarang: string; namaBarang: string | null; qtyOrder: number; hargaSatuan: number; totalNilai: number }> =
          items.length > 0
            ? items.map((it: any) => ({ id: Number(it.id), kodeBarang: String(it.kodeBarang || '').trim(), namaBarang: it.namaBarang ?? null, qtyOrder: toNum(it.qtyOrder), hargaSatuan: round2(toNum(it.hargaSatuan)), totalNilai: round2(toNum(it.totalNilai) || (toNum(it.qtyOrder) * toNum(it.hargaSatuan))) }))
            : [{ id: null, kodeBarang: String(existing.kodeBarang || '').trim(), namaBarang: existing.namaBarang ?? null, qtyOrder: toNum(existing.qtyOrder), hargaSatuan: round2(toNum(existing.hargaSatuan)), totalNilai: round2(toNum(existing.totalNilai) || (toNum(existing.qtyOrder) * toNum(existing.hargaSatuan))) }];

        // Gabungkan item dengan kodeBarang sama sebelum membuat antrean inbound_log.
        const mergedMap = new Map<string, { firstItemId: number | null; kodeBarang: string; namaBarang: string | null; qtyOrder: number; hargaSatuan: number; totalNilai: number }>();
        for (const it of lineItems) {
          const key = it.kodeBarang;
          const prev = mergedMap.get(key);
          if (!prev) {
            mergedMap.set(key, { firstItemId: it.id, kodeBarang: it.kodeBarang, namaBarang: it.namaBarang, qtyOrder: it.qtyOrder, hargaSatuan: it.hargaSatuan, totalNilai: it.totalNilai });
          } else {
            prev.qtyOrder = round2(prev.qtyOrder + it.qtyOrder);
            prev.totalNilai = round2(prev.totalNilai + it.totalNilai);
            if (!prev.namaBarang && it.namaBarang) prev.namaBarang = it.namaBarang;
            prev.hargaSatuan = prev.qtyOrder > 0 ? round2(prev.totalNilai / prev.qtyOrder) : prev.hargaSatuan;
          }
        }
        const mergedLines = Array.from(mergedMap.values());

        // Buat inbound_log TERLEBIH DAHULU sebelum mengubah status PO ke APPROVED.
        for (const line of mergedLines) {
          const dup = await db.select({ id: inboundLog.id }).from(inboundLog).where(and(eq(inboundLog.pengajuanId, id), eq(inboundLog.kodeBarang, line.kodeBarang))).limit(1);
          if (dup[0]) continue;
          try {
            await db.insert(inboundLog).values({
              noDokumen: existing.noPoSupplier,
              tanggal: getTodayWitaIso(),
              supplier: existing.supplier ?? null,
              kodeBarang: line.kodeBarang,
              namaBarang: line.namaBarang,
              qtyTarget: String(line.qtyOrder),
              qtyDiterima: '0',
              qtyLolosQc: '0',
              qtyReject: '0',
              statusQc: 'PENDING_QC',
              hargaSatuan: String(round2(line.hargaSatuan)),
              pengajuanId: id,
              pengajuanItemId: line.firstItemId,
              catatan: 'Auto-created dari Approval ' + existing.noPoSupplier,
            });
          } catch (insertError) {
            const dup2 = await db.select({ id: inboundLog.id }).from(inboundLog).where(and(eq(inboundLog.pengajuanId, id), eq(inboundLog.kodeBarang, line.kodeBarang))).limit(1);
            if (dup2[0]) continue;
            const msg = insertError instanceof Error ? insertError.message : String(insertError);
            console.error('[procurement] inbound auto-create failed:', insertError);
            return NextResponse.json({ ok: false, error: 'Gagal membuat antrean inbound (PENDING_QC). Status PO tetap PENDING_APPROVAL, silakan coba lagi.', detail: process.env.NODE_ENV === 'production' ? undefined : msg }, { status: 500 });
          }
        }

        const claimed = await db.update(pengajuanOrder)
          .set({ status: 'APPROVED', approvedBy: actor, approvedAt: now, alasanTolak: null })
          .where(and(eq(pengajuanOrder.id, id), eq(pengajuanOrder.status, 'PENDING_APPROVAL')))
          .returning(headerFields);
        const finalHeader = claimed[0] ?? (await db.select(headerFields).from(pengajuanOrder).where(eq(pengajuanOrder.id, id)).limit(1))[0] ?? existing;
        const finalItems = await db.select().from(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, id));
        return NextResponse.json({ ok: true, entity, row: mapHeader(finalHeader, finalItems) });
      }
      if (action === 'reject') {
        const alasan = String(body.alasanTolak ?? body.alasan ?? '').trim(); if (!alasan) return jsonError('Alasan penolakan wajib diisi.');
        if (existing.status !== 'PENDING_APPROVAL') return jsonError('Hanya PO dengan status PENDING_APPROVAL yang dapat ditolak.');
        const updated = await db.update(pengajuanOrder).set({ status: 'REJECTED', approvedBy: actor, approvedAt: now, alasanTolak: alasan }).where(and(eq(pengajuanOrder.id, id), eq(pengajuanOrder.status, 'PENDING_APPROVAL'))).returning(headerFields);
        const items = await db.select().from(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, id));
        return NextResponse.json({ ok: true, entity, row: updated[0] ? mapHeader(updated[0], items) : mapHeader(existing, items) });
      }
      // cancel
      const alasan = String(body.alasan ?? body.alasanBatal ?? body.reason ?? body.alasanTolak ?? '').trim();
      if (!alasan) return jsonError('Alasan pembatalan wajib diisi.');
      if (existing.status === 'CANCELLED' || existing.status === 'COMPLETED') return jsonError('PO dengan status ini tidak dapat dibatalkan.');

      const inboundRows = await db.select({ id: inboundLog.id, statusQc: inboundLog.statusQc, catatan: inboundLog.catatan }).from(inboundLog).where(eq(inboundLog.pengajuanId, id));
      const blocked = inboundRows.find((r: any) => {
        const s = String(r.statusQc ?? '').trim().toUpperCase();
        return s !== '' && s !== 'PENDING' && s !== 'PENDING_QC' && s !== 'CANCELLED';
      });
      if (blocked) {
        return NextResponse.json({ ok: false, error: 'PO tidak dapat dibatalkan karena sudah ada proses inbound/QC yang berjalan atau selesai. Batalkan/selesaikan inbound terkait terlebih dahulu.' }, { status: 409 });
      }

      for (const r of inboundRows) {
        const s = String(r.statusQc ?? '').trim().toUpperCase();
        if (s === 'CANCELLED') continue;
        const note = ((r.catatan ? String(r.catatan) + '\n' : '') + '[Dibatalkan dari PO ' + existing.noPoSupplier + '] ' + alasan).trim();
        await db.update(inboundLog)
          .set({ statusQc: 'CANCELLED', catatan: note })
          .where(and(eq(inboundLog.id, r.id), or(eq(inboundLog.statusQc, 'PENDING'), eq(inboundLog.statusQc, 'PENDING_QC'))));
      }

      const updated = await db.update(pengajuanOrder).set({ status: 'CANCELLED', alasanTolak: alasan }).where(and(eq(pengajuanOrder.id, id), ne(pengajuanOrder.status, 'CANCELLED'), ne(pengajuanOrder.status, 'COMPLETED'))).returning(headerFields);
      const items = await db.select().from(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, id));
      return NextResponse.json({ ok: true, entity, row: updated[0] ? mapHeader(updated[0], items) : mapHeader(existing, items) });
    }

    if (action === 'signature') {
      const ttdPihakPertamaResult = parseSignatureDataUrl(body.ttdPihakPertama, 'pihak pertama');
      if (!ttdPihakPertamaResult.ok) return jsonError(ttdPihakPertamaResult.error);
      const ttdPihakKeduaResult = parseSignatureDataUrl(body.ttdPihakKedua, 'pihak kedua');
      if (!ttdPihakKeduaResult.ok) return jsonError(ttdPihakKeduaResult.error);
      const nextCatatanKesepakatan = buildMetaFromExisting(existing, {
        ttdPihakPertama: ttdPihakPertamaResult.value,
        ttdPihakKedua: ttdPihakKeduaResult.value,
      });
      const updated = await db.update(pengajuanOrder)
        .set({ catatanKesepakatan: nextCatatanKesepakatan })
        .where(eq(pengajuanOrder.id, id))
        .returning(headerFields);
      const items = await db.select().from(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, id));
      return NextResponse.json({ ok: true, entity, row: updated[0] ? mapHeader(updated[0], items) : mapHeader(existing, items) });
    }

    const existingItems = await db.select().from(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, id));
    const itemUpdates = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : null;
    if (itemUpdates && itemUpdates.length > 0 && existingItems.length > 0) {
      const byId = new Map(existingItems.map((it: any) => [Number(it.id), it]));
      for (const u of itemUpdates) {
        const itemId = Number(u.id); if (!byId.has(itemId)) continue;
        const qtyTerealisasi = normalizeNumber(u.qtyTerealisasi, NaN); if (!Number.isFinite(qtyTerealisasi) || qtyTerealisasi < 0) return jsonError('qtyTerealisasi item tidak valid.');
        await db.update(pengajuanOrderItems).set({ qtyTerealisasi: String(qtyTerealisasi) }).where(eq(pengajuanOrderItems.id, itemId));
      }
    }
    const refreshedItems = await db.select().from(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, id));
    const hasItems = refreshedItems.length > 0;
    const totalQty = hasItems ? round2(refreshedItems.reduce((a: number, it: any) => a + toNum(it.qtyOrder), 0)) : toNum(existing.qtyOrder);
    const totalTerealisasi = hasItems ? round2(refreshedItems.reduce((a: number, it: any) => a + toNum(it.qtyTerealisasi), 0)) : (body.qtyTerealisasi !== undefined ? normalizeNumber(body.qtyTerealisasi, toNum(existing.qtyTerealisasi)) : toNum(existing.qtyTerealisasi));
    if (!Number.isFinite(totalTerealisasi) || totalTerealisasi < 0) return jsonError('qtyTerealisasi tidak valid.');
    const nextHargaSatuanRaw = body.hargaSatuan !== undefined ? (body.hargaSatuan === '' || body.hargaSatuan === null ? 0 : normalizeNumber(body.hargaSatuan, NaN)) : toNum(existing.hargaSatuan);
    if (!Number.isFinite(nextHargaSatuanRaw) || nextHargaSatuanRaw < 0) return jsonError('hargaSatuan tidak valid (harus >= 0).');
    const nextHargaSatuan = round2(nextHargaSatuanRaw);
    const nextTotalNilai = hasItems ? round2(refreshedItems.reduce((a: number, it: any) => a + toNum(it.totalNilai), 0)) : round2((toNum(existing.qtyOrder) || totalQty) * nextHargaSatuan);

    const nextJenisDokumen = body.jenisDokumen !== undefined ? normalizeJenisDokumen(body.jenisDokumen) : normalizeJenisDokumen(existing.jenisDokumen);
    const metaExisting = parseMeta(existing.catatanKesepakatan);
    const nextPihakPertamaNama = body.pihakPertamaNama !== undefined ? String(body.pihakPertamaNama ?? '').trim() : (metaExisting.pihakPertamaNama ?? '');
    const nextPihakPertamaJabatan = body.pihakPertamaJabatan !== undefined ? String(body.pihakPertamaJabatan ?? '').trim() : (metaExisting.pihakPertamaJabatan ?? '');
    const nextPihakKeduaNama = body.pihakKeduaNama !== undefined ? (String(body.pihakKeduaNama ?? '').trim() || (nextJenisDokumen === 'DENGAN_KESEPAKATAN' ? null : '-')) : (existing.pihakKeduaNama ?? (nextJenisDokumen === 'DENGAN_KESEPAKATAN' ? null : '-'));
    const nextPihakKeduaJabatan = body.pihakKeduaJabatan !== undefined ? (String(body.pihakKeduaJabatan ?? '').trim() || (nextJenisDokumen === 'DENGAN_KESEPAKATAN' ? null : '-')) : (existing.pihakKeduaJabatan ?? (nextJenisDokumen === 'DENGAN_KESEPAKATAN' ? null : '-'));
    if (nextJenisDokumen === 'DENGAN_KESEPAKATAN' && !nextPihakKeduaNama) return jsonError('Nama pihak kedua wajib diisi untuk dokumen dengan kesepakatan.');

    let nextLamaPengerjaanHari = existing.lamaPengerjaanHari === null || existing.lamaPengerjaanHari === undefined ? (nextJenisDokumen === 'DENGAN_KESEPAKATAN' ? 21 : 0) : Number(existing.lamaPengerjaanHari);
    if (body.lamaPengerjaanHari !== undefined) { if (body.lamaPengerjaanHari === '' || body.lamaPengerjaanHari === null) nextLamaPengerjaanHari = nextJenisDokumen === 'DENGAN_KESEPAKATAN' ? 21 : 0; else { const n = toIntOrNull(body.lamaPengerjaanHari); if (n === null || n < 0) return jsonError('lamaPengerjaanHari tidak valid (harus >= 0).'); nextLamaPengerjaanHari = n; } }

    const persenDpRaw = body.persenDp !== undefined && body.persenDp !== null && body.persenDp !== '' ? Number(body.persenDp) : NaN;
    const nextPersenDp = Number.isFinite(persenDpRaw)
      ? clamp(round2(persenDpRaw), 0, 100)
      : (typeof metaExisting.persenDp === 'number' ? round2(metaExisting.persenDp) : (nextJenisDokumen === 'DENGAN_KESEPAKATAN' ? 50 : 0));
    const nextNominalDp = Math.round(nextTotalNilai * nextPersenDp / 100);
    const nextDendaRaw = body.dendaPerUnit !== undefined ? (body.dendaPerUnit === '' || body.dendaPerUnit === null ? 0 : normalizeNumber(body.dendaPerUnit, NaN)) : toNum(existing.dendaPerUnit);
    if (!Number.isFinite(nextDendaRaw) || nextDendaRaw < 0) return jsonError('dendaPerUnit tidak valid (harus >= 0).');

    const nextTanggalPengajuan = body.tanggalPengajuan !== undefined ? (normalizeDateToWitaIso(body.tanggalPengajuan) || String(existing.tanggalPengajuan)) : String(existing.tanggalPengajuan);
    const nextTanggalJatuhTempo = addDaysIso(nextTanggalPengajuan, nextLamaPengerjaanHari);
    const nextCatatanTambahan = body.catatanKesepakatan !== undefined ? (String(body.catatanKesepakatan ?? '').trim() || null) : (metaExisting.catatanTambahan ?? (typeof existing.catatanKesepakatan === 'string' && !existing.catatanKesepakatan.trim().startsWith('{') ? existing.catatanKesepakatan : null));
    const nextTtdPihakPertamaResult: SignatureParseResult = body.ttdPihakPertama !== undefined
      ? parseSignatureDataUrl(body.ttdPihakPertama, 'pihak pertama')
      : { ok: true, value: metaExisting.ttdPihakPertama ?? null };
    if (!nextTtdPihakPertamaResult.ok) return jsonError(nextTtdPihakPertamaResult.error);
    const nextTtdPihakKeduaResult: SignatureParseResult = body.ttdPihakKedua !== undefined
      ? parseSignatureDataUrl(body.ttdPihakKedua, 'pihak kedua')
      : { ok: true, value: metaExisting.ttdPihakKedua ?? null };
    if (!nextTtdPihakKeduaResult.ok) return jsonError(nextTtdPihakKeduaResult.error);
    const nextCatatanKesepakatan = buildMeta({
      pihakPertamaNama: nextPihakPertamaNama,
      pihakPertamaJabatan: nextPihakPertamaJabatan,
      persenDp: nextPersenDp,
      nominalDp: nextNominalDp,
      tanggalJatuhTempo: nextTanggalJatuhTempo,
      catatanTambahan: nextCatatanTambahan,
      ttdPihakPertama: nextTtdPihakPertamaResult.value,
      ttdPihakKedua: nextTtdPihakKeduaResult.value,
    });

    const requestedStatus = normalizeStatus(body.status);
    let nextStatus = requestedStatus;
    if (!nextStatus) { const current = normalizeStatus(existing.status); if (current === 'PENDING_APPROVAL' || current === 'APPROVED' || current === 'REJECTED') nextStatus = current; else if (totalTerealisasi <= 0) nextStatus = 'ON_PROGRESS'; else if (totalTerealisasi < totalQty) nextStatus = 'PARTIAL'; else nextStatus = 'COMPLETED'; }
    if (requestedStatus && !canManageUsers(session.role) && ['CANCELLED', 'COMPLETED', 'APPROVED', 'REJECTED'].includes(requestedStatus)) {
      return jsonError('Akses ditolak. Role Anda tidak dapat mengubah status PO secara manual ke status tersebut.', 403);
    }
    if (!canManageUsers(session.role) && (nextStatus === 'APPROVED' || nextStatus === 'REJECTED')) return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD/SUPER_ADMIN yang dapat menetapkan status approval.', 403);

    const updated = await db.update(pengajuanOrder).set({
      tanggalPengajuan: nextTanggalPengajuan,
      qtyOrder: String(totalQty), qtyTerealisasi: String(totalTerealisasi), hargaSatuan: String(nextHargaSatuan), totalNilai: String(nextTotalNilai), status: nextStatus,
      catatan: body.catatan !== undefined ? (String(body.catatan ?? '').trim() || null) : existing.catatan,
      estimasiTiba: body.estimasiTiba !== undefined ? normalizeDateToWitaIso(body.estimasiTiba) : existing.estimasiTiba,
      perihal: body.perihal !== undefined ? (String(body.perihal ?? '').trim() || null) : existing.perihal,
      supplier: body.supplier !== undefined ? (String(body.supplier ?? '').trim() || null) : (existing.supplier ?? null),
      jenisDokumen: nextJenisDokumen, pihakKeduaNama: nextPihakKeduaNama,
      pihakKeduaJabatan: nextPihakKeduaJabatan,
      dpNominal: String(nextNominalDp), lamaPengerjaanHari: nextLamaPengerjaanHari, dendaPerUnit: String(round2(nextDendaRaw)),
      catatanKesepakatan: nextCatatanKesepakatan,
      linkDrivePdf: body.linkDrivePdf !== undefined ? (String(body.linkDrivePdf ?? '').trim() || null) : (existing.linkDrivePdf ?? null),
    }).where(eq(pengajuanOrder.id, id)).returning(headerFields);
    const finalItems = await db.select().from(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, id));
    return NextResponse.json({ ok: true, entity, row: updated[0] ? mapHeader(updated[0], finalItems) : null });
  } catch (error) { const message = error instanceof Error ? error.message : 'Unknown error'; console.error('[procurement] PATCH failed:', error); return NextResponse.json({ ok: false, error: 'Gagal memperbarui pengajuan order.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 }); }
}
