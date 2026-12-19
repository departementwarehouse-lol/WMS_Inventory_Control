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

const ALLOWED_STATUS = ['PENDING_APPROVAL','APPROVED','REJECTED','ON_PROGRESS','PARTIAL','COMPLETED','CANCELLED'] as const;
type ProcurementStatus = (typeof ALLOWED_STATUS)[number];
function normalizeStatus(value: unknown): ProcurementStatus | null { const s = String(value ?? '').trim().toUpperCase(); return (ALLOWED_STATUS as readonly string[]).includes(s) ? (s as ProcurementStatus) : null; }
function roleUpper(role: unknown): string { return String(role ?? '').trim().toUpperCase(); }
function canCreateProcurement(role: unknown): boolean { return ['STAFF','FINANCE','SPV','SUPERVISOR','HOD','SUPER_ADMIN'].includes(roleUpper(role)); }
function isViewer(role: unknown): boolean { return roleUpper(role) === 'VIEWER'; }
function normalizeJenisDokumen(value: unknown): 'TANPA_KESEPAKATAN' | 'DENGAN_KESEPAKATAN' { const s = String(value ?? '').trim().toUpperCase(); return s === 'DENGAN_KESEPAKATAN' ? 'DENGAN_KESEPAKATAN' : 'TANPA_KESEPAKATAN'; }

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
  return {
    id: r.id, noPoSupplier: r.noPoSupplier, tanggalPengajuan: r.tanggalPengajuan, supplier: r.supplier ?? null,
    kodeBarang: r.kodeBarang, namaBarang: r.namaBarang ?? null,
    qtyOrder: toNum(r.qtyOrder) || totalQty, qtyTerealisasi: toNum(r.qtyTerealisasi) || totalReal,
    estimasiTiba: r.estimasiTiba ?? null, perihal: r.perihal ?? null,
    hargaSatuan: toNum(r.hargaSatuan), totalNilai: toNum(r.totalNilai) || totalNilai,
    status: r.status, approvedBy: r.approvedBy ?? null, approvedAt: r.approvedAt ? new Date(r.approvedAt).toISOString() : null, alasanTolak: r.alasanTolak ?? null,
    jenisDokumen: r.jenisDokumen ?? 'TANPA_KESEPAKATAN', pihakKeduaNama: r.pihakKeduaNama ?? null, pihakKeduaJabatan: r.pihakKeduaJabatan ?? null,
    dpNominal: toNum(r.dpNominal), lamaPengerjaanHari: r.lamaPengerjaanHari === null || r.lamaPengerjaanHari === undefined ? null : Number(r.lamaPengerjaanHari),
    dendaPerUnit: toNum(r.dendaPerUnit), catatanKesepakatan: r.catatanKesepakatan ?? null, linkDrivePdf: r.linkDrivePdf ?? null, catatan: r.catatan ?? null,
    items: mappedItems, itemCount: mappedItems.length, totalQty,
  };
}

async function generateNoPo(db: any, entity: WarehouseEntity, tanggalPengajuan: string, jenisDokumen: string): Promise<string> {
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
    const limit = Math.min(300, Math.max(1, Number(url.searchParams.get('limit') || 200)));
    const conditions = [] as any[]; if (statusFilter) conditions.push(eq(pengajuanOrder.status, statusFilter));
    if (q) { const like = `%${q}%`; conditions.push(or(ilike(pengajuanOrder.noPoSupplier, like), ilike(pengajuanOrder.supplier, like), ilike(pengajuanOrder.kodeBarang, like), ilike(pengajuanOrder.namaBarang, like), ilike(pengajuanOrder.perihal, like))); }
    const whereClause = conditions.length === 0 ? undefined : and(...conditions);
    const rows = await db.select(headerFields).from(pengajuanOrder).where(whereClause).orderBy(desc(pengajuanOrder.tanggalPengajuan), desc(pengajuanOrder.id)).limit(limit);
    const ids = rows.map((r: any) => r.id);
    let itemRows: any[] = []; if (ids.length > 0) itemRows = await db.select().from(pengajuanOrderItems).where(inArray(pengajuanOrderItems.pengajuanId, ids));
    const itemsByPo = new Map<number, any[]>(); for (const it of itemRows) { const arr = itemsByPo.get(it.pengajuanId) || []; arr.push(it); itemsByPo.set(it.pengajuanId, arr); }
    return NextResponse.json({ ok: true, entity, filters: { q, status: statusFilter }, rows: rows.map((r: any) => mapHeader(r, itemsByPo.get(r.id) || [])) });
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
    const pihakKeduaNama = String(body.pihakKeduaNama ?? '').trim() || null;
    const pihakKeduaJabatan = String(body.pihakKeduaJabatan ?? '').trim() || null;
    const dpNominal = round2(Math.max(0, normalizeNumber(body.dpNominal, 0)));
    const lamaPengerjaanHari = body.lamaPengerjaanHari === undefined || body.lamaPengerjaanHari === null || body.lamaPengerjaanHari === '' ? null : toIntOrNull(body.lamaPengerjaanHari);
    const dendaPerUnit = round2(Math.max(0, normalizeNumber(body.dendaPerUnit, 0)));
    const catatanKesepakatan = String(body.catatanKesepakatan ?? '').trim() || null;
    const linkDrivePdf = String(body.linkDrivePdf ?? '').trim() || null;
    if (lamaPengerjaanHari !== null && lamaPengerjaanHari < 0) return jsonError('lamaPengerjaanHari tidak valid (harus >= 0).');
    if (jenisDokumen === 'DENGAN_KESEPAKATAN' && !pihakKeduaNama) return jsonError('Nama pihak kedua wajib diisi untuk dokumen dengan kesepakatan.');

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
    if (!noPoSupplier) noPoSupplier = await generateNoPo(db, entity, tanggalPengajuan, jenisDokumen);

    const inserted = await db.insert(pengajuanOrder).values({
      noPoSupplier, tanggalPengajuan, supplier: supplier || null,
      kodeBarang: prepared[0].kodeBarang, namaBarang: prepared[0].namaBarang,
      qtyOrder: String(totalQty), qtyTerealisasi: '0', estimasiTiba, perihal,
      hargaSatuan: String(prepared[0].hargaSatuan), totalNilai: String(totalNilai),
      status: 'PENDING_APPROVAL', jenisDokumen, pihakKeduaNama, pihakKeduaJabatan,
      dpNominal: String(dpNominal), lamaPengerjaanHari, dendaPerUnit: String(dendaPerUnit), catatanKesepakatan, linkDrivePdf, catatan,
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
        // Idempotensi tanpa transaksi (neon-http): klaim header hanya jika belum APPROVED.
        const claimed = await db.update(pengajuanOrder)
          .set({ status: 'APPROVED', approvedBy: actor, approvedAt: now, alasanTolak: null })
          .where(and(eq(pengajuanOrder.id, id), eq(pengajuanOrder.status, 'PENDING_APPROVAL')))
          .returning(headerFields);
        const items = await db.select().from(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, id));

        if (claimed[0]) {
          const header = claimed[0];
          const lineItems: Array<{ id: number | null; kodeBarang: string; namaBarang: string | null; qtyOrder: unknown; hargaSatuan: unknown }> =
            items.length > 0
              ? items.map((it: any) => ({ id: Number(it.id), kodeBarang: it.kodeBarang, namaBarang: it.namaBarang ?? null, qtyOrder: it.qtyOrder, hargaSatuan: it.hargaSatuan }))
              : [{ id: null, kodeBarang: header.kodeBarang, namaBarang: header.namaBarang ?? null, qtyOrder: header.qtyOrder, hargaSatuan: header.hargaSatuan }];

          for (const it of lineItems) {
            // Cegah duplikasi sebelum insert (index unik partial di DB jadi pengaman terakhir).
            const dup = it.id !== null
              ? await db.select({ id: inboundLog.id }).from(inboundLog).where(eq(inboundLog.pengajuanItemId, it.id)).limit(1)
              : await db.select({ id: inboundLog.id }).from(inboundLog).where(and(eq(inboundLog.pengajuanId, id), eq(inboundLog.noDokumen, header.noPoSupplier))).limit(1);
            if (dup[0]) continue;

            try {
              await db.insert(inboundLog).values({
                noDokumen: header.noPoSupplier,
                tanggal: getTodayWitaIso(),
                supplier: header.supplier ?? null,
                kodeBarang: it.kodeBarang,
                namaBarang: it.namaBarang,
                qtyTarget: String(toNum(it.qtyOrder)),
                qtyDiterima: '0',
                qtyLolosQc: '0',
                qtyReject: '0',
                statusQc: 'PENDING_QC',
                hargaSatuan: String(round2(toNum(it.hargaSatuan))),
                pengajuanId: id,
                pengajuanItemId: it.id,
                catatan: `Auto-created dari Approval ${header.noPoSupplier}`,
              });
            } catch (insertError) {
              // Unique partial index (pengajuan_item_id) bisa menolak duplikasi saat race.
              console.error('[procurement] inbound auto-create skipped:', insertError);
            }
          }
        }

        return NextResponse.json({ ok: true, entity, row: mapHeader(claimed[0] ?? existing, items) });
      }
      if (action === 'reject') {
        const alasan = String(body.alasanTolak ?? '').trim(); if (!alasan) return jsonError('Alasan penolakan wajib diisi.');
        if (existing.status !== 'PENDING_APPROVAL') return jsonError('Hanya PO dengan status PENDING_APPROVAL yang dapat ditolak.');
        const updated = await db.update(pengajuanOrder).set({ status: 'REJECTED', approvedBy: actor, approvedAt: now, alasanTolak: alasan }).where(and(eq(pengajuanOrder.id, id), eq(pengajuanOrder.status, 'PENDING_APPROVAL'))).returning(headerFields);
        const items = await db.select().from(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, id));
        return NextResponse.json({ ok: true, entity, row: updated[0] ? mapHeader(updated[0], items) : mapHeader(existing, items) });
      }
      if (existing.status === 'CANCELLED' || existing.status === 'COMPLETED') return jsonError('PO dengan status ini tidak dapat dibatalkan.');
      const updated = await db.update(pengajuanOrder).set({ status: 'CANCELLED' }).where(and(eq(pengajuanOrder.id, id), ne(pengajuanOrder.status, 'CANCELLED'), ne(pengajuanOrder.status, 'COMPLETED'))).returning(headerFields);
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
    const nextDpRaw = body.dpNominal !== undefined ? (body.dpNominal === '' || body.dpNominal === null ? 0 : normalizeNumber(body.dpNominal, NaN)) : toNum(existing.dpNominal);
    if (!Number.isFinite(nextDpRaw) || nextDpRaw < 0) return jsonError('dpNominal tidak valid (harus >= 0).');
    const nextDendaRaw = body.dendaPerUnit !== undefined ? (body.dendaPerUnit === '' || body.dendaPerUnit === null ? 0 : normalizeNumber(body.dendaPerUnit, NaN)) : toNum(existing.dendaPerUnit);
    if (!Number.isFinite(nextDendaRaw) || nextDendaRaw < 0) return jsonError('dendaPerUnit tidak valid (harus >= 0).');
    let nextLamaPengerjaanHari = existing.lamaPengerjaanHari === null || existing.lamaPengerjaanHari === undefined ? null : Number(existing.lamaPengerjaanHari);
    if (body.lamaPengerjaanHari !== undefined) { if (body.lamaPengerjaanHari === '' || body.lamaPengerjaanHari === null) nextLamaPengerjaanHari = null; else { const n = toIntOrNull(body.lamaPengerjaanHari); if (n === null || n < 0) return jsonError('lamaPengerjaanHari tidak valid (harus >= 0).'); nextLamaPengerjaanHari = n; } }
    const nextJenisDokumen = body.jenisDokumen !== undefined ? normalizeJenisDokumen(body.jenisDokumen) : normalizeJenisDokumen(existing.jenisDokumen);
    const nextPihakKeduaNama = body.pihakKeduaNama !== undefined ? (String(body.pihakKeduaNama ?? '').trim() || null) : (existing.pihakKeduaNama ?? null);
    if (nextJenisDokumen === 'DENGAN_KESEPAKATAN' && !nextPihakKeduaNama) return jsonError('Nama pihak kedua wajib diisi untuk dokumen dengan kesepakatan.');

    const requestedStatus = normalizeStatus(body.status);
    let nextStatus = requestedStatus;
    if (!nextStatus) { const current = normalizeStatus(existing.status); if (current === 'PENDING_APPROVAL' || current === 'APPROVED' || current === 'REJECTED') nextStatus = current; else if (totalTerealisasi <= 0) nextStatus = 'ON_PROGRESS'; else if (totalTerealisasi < totalQty) nextStatus = 'PARTIAL'; else nextStatus = 'COMPLETED'; }
    if (requestedStatus && !canManageUsers(session.role) && ['CANCELLED', 'COMPLETED', 'APPROVED', 'REJECTED'].includes(requestedStatus)) {
      return jsonError('Akses ditolak. Role Anda tidak dapat mengubah status PO secara manual ke status tersebut.', 403);
    }
    if (!canManageUsers(session.role) && (nextStatus === 'APPROVED' || nextStatus === 'REJECTED')) return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD/SUPER_ADMIN yang dapat menetapkan status approval.', 403);

    const updated = await db.update(pengajuanOrder).set({
      qtyOrder: String(totalQty), qtyTerealisasi: String(totalTerealisasi), hargaSatuan: String(nextHargaSatuan), totalNilai: String(nextTotalNilai), status: nextStatus,
      catatan: body.catatan !== undefined ? (String(body.catatan ?? '').trim() || null) : existing.catatan,
      estimasiTiba: body.estimasiTiba !== undefined ? normalizeDateToWitaIso(body.estimasiTiba) : existing.estimasiTiba,
      perihal: body.perihal !== undefined ? (String(body.perihal ?? '').trim() || null) : existing.perihal,
      jenisDokumen: nextJenisDokumen, pihakKeduaNama: nextPihakKeduaNama,
      pihakKeduaJabatan: body.pihakKeduaJabatan !== undefined ? (String(body.pihakKeduaJabatan ?? '').trim() || null) : (existing.pihakKeduaJabatan ?? null),
      dpNominal: String(round2(nextDpRaw)), lamaPengerjaanHari: nextLamaPengerjaanHari, dendaPerUnit: String(round2(nextDendaRaw)),
      catatanKesepakatan: body.catatanKesepakatan !== undefined ? (String(body.catatanKesepakatan ?? '').trim() || null) : (existing.catatanKesepakatan ?? null),
      linkDrivePdf: body.linkDrivePdf !== undefined ? (String(body.linkDrivePdf ?? '').trim() || null) : (existing.linkDrivePdf ?? null),
    }).where(eq(pengajuanOrder.id, id)).returning(headerFields);
    const finalItems = await db.select().from(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, id));
    return NextResponse.json({ ok: true, entity, row: updated[0] ? mapHeader(updated[0], finalItems) : null });
  } catch (error) { const message = error instanceof Error ? error.message : 'Unknown error'; console.error('[procurement] PATCH failed:', error); return NextResponse.json({ ok: false, error: 'Gagal memperbarui pengajuan order.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 }); }
}
