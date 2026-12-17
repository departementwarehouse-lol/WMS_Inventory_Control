import { and, desc, eq, ilike, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { masterBarang, pengajuanOrder } from '@/db/schema/warehouse';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso } from '@/lib/warehouse';
import { canManageUsers } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

const ALLOWED_STATUS = [
  'PENDING_APPROVAL',
  'APPROVED',
  'REJECTED',
  'ON_PROGRESS',
  'PARTIAL',
  'COMPLETED',
  'CANCELLED',
] as const;
type ProcurementStatus = (typeof ALLOWED_STATUS)[number];

function normalizeStatus(value: unknown): ProcurementStatus | null {
  const s = String(value ?? '').trim().toUpperCase();
  return (ALLOWED_STATUS as readonly string[]).includes(s) ? (s as ProcurementStatus) : null;
}

function roleUpper(role: unknown): string {
  return String(role ?? '').trim().toUpperCase();
}

function canCreateProcurement(role: unknown): boolean {
  return ['STAFF', 'FINANCE', 'SPV', 'SUPERVISOR', 'HOD'].includes(roleUpper(role));
}

function isViewer(role: unknown): boolean {
  return roleUpper(role) === 'VIEWER';
}

function mapRow(r: any) {
  return {
    id: r.id,
    noPoSupplier: r.noPoSupplier,
    tanggalPengajuan: r.tanggalPengajuan,
    supplier: r.supplier ?? null,
    kodeBarang: r.kodeBarang,
    namaBarang: r.namaBarang ?? null,
    qtyOrder: toNum(r.qtyOrder),
    qtyTerealisasi: toNum(r.qtyTerealisasi),
    estimasiTiba: r.estimasiTiba ?? null,
    perihal: r.perihal ?? null,
    hargaSatuan: toNum(r.hargaSatuan),
    totalNilai: toNum(r.totalNilai),
    status: r.status,
    approvedBy: r.approvedBy ?? null,
    approvedAt: r.approvedAt ? new Date(r.approvedAt).toISOString() : null,
    alasanTolak: r.alasanTolak ?? null,
    catatan: r.catatan ?? null,
  };
}

const selectFields = {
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
  catatan: pengajuanOrder.catatan,
};

export async function GET(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity } = ctx;

    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim();
    const statusFilter = normalizeStatus(url.searchParams.get('status'));
    const limit = Math.min(300, Math.max(1, Number(url.searchParams.get('limit') || 200)));

    const conditions = [] as any[];
    if (statusFilter) conditions.push(eq(pengajuanOrder.status, statusFilter));
    if (q) {
      const like = `%${q}%`;
      conditions.push(
        or(
          ilike(pengajuanOrder.noPoSupplier, like),
          ilike(pengajuanOrder.supplier, like),
          ilike(pengajuanOrder.kodeBarang, like),
          ilike(pengajuanOrder.namaBarang, like),
          ilike(pengajuanOrder.perihal, like)
        )
      );
    }

    const whereClause = conditions.length === 0 ? undefined : and(...conditions);

    const rows = await db
      .select(selectFields)
      .from(pengajuanOrder)
      .where(whereClause)
      .orderBy(desc(pengajuanOrder.tanggalPengajuan), desc(pengajuanOrder.id))
      .limit(limit);

    return NextResponse.json({
      ok: true,
      entity,
      filters: { q, status: statusFilter },
      rows: rows.map(mapRow),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[procurement] GET failed:', error);
    return NextResponse.json(
      { ok: false, error: 'Gagal memuat data pengajuan order.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;

    if (!canCreateProcurement(session.role)) {
      return jsonError('Akses ditolak. VIEWER tidak dapat membuat pengajuan order.', 403);
    }

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const noPoSupplier = String(body.noPoSupplier ?? '').trim();
    const supplier = String(body.supplier ?? '').trim();
    const kodeBarang = String(body.kodeBarang ?? '').trim();
    const perihal = String(body.perihal ?? '').trim() || null;
    const qtyOrder = normalizeNumber(body.qtyOrder, NaN);
    const hargaSatuanRaw = body.hargaSatuan === undefined || body.hargaSatuan === null || body.hargaSatuan === '' ? 0 : normalizeNumber(body.hargaSatuan, NaN);
    const tanggalPengajuan = normalizeDateToWitaIso(body.tanggalPengajuan) || getTodayWitaIso();
    const estimasiTiba = normalizeDateToWitaIso(body.estimasiTiba);
    const catatan = String(body.catatan ?? '').trim() || null;

    if (!noPoSupplier) return jsonError('noPoSupplier wajib diisi.');
    if (!kodeBarang) return jsonError('kodeBarang wajib diisi.');
    if (!Number.isFinite(qtyOrder) || qtyOrder <= 0) return jsonError('qtyOrder harus lebih dari 0.');
    if (!Number.isFinite(hargaSatuanRaw) || hargaSatuanRaw < 0) return jsonError('hargaSatuan tidak valid (harus >= 0).');

    const hargaSatuan = Math.round((hargaSatuanRaw + Number.EPSILON) * 100) / 100;
    const totalNilai = Math.round((qtyOrder * hargaSatuan + Number.EPSILON) * 100) / 100;

    const skuRows = await db
      .select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang })
      .from(masterBarang)
      .where(eq(masterBarang.kodeBarang, kodeBarang))
      .limit(1);
    const sku = skuRows[0];
    if (!sku) return jsonError(`SKU ${kodeBarang} tidak ditemukan.`, 404);

    const namaBarang = String(body.namaBarang ?? '').trim() || sku.namaBarang;

    const inserted = await db
      .insert(pengajuanOrder)
      .values({
        noPoSupplier,
        tanggalPengajuan,
        supplier: supplier || null,
        kodeBarang,
        namaBarang,
        qtyOrder: String(qtyOrder),
        qtyTerealisasi: '0',
        estimasiTiba,
        perihal,
        hargaSatuan: String(hargaSatuan),
        totalNilai: String(totalNilai),
        status: 'PENDING_APPROVAL',
        catatan,
      })
      .returning(selectFields);

    const row = inserted[0];
    return NextResponse.json({ ok: true, entity, row: row ? mapRow(row) : null }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[procurement] POST failed:', error);
    return NextResponse.json(
      { ok: false, error: 'Gagal menyimpan pengajuan order.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;

    if (isViewer(session.role)) {
      return jsonError('Akses ditolak. VIEWER tidak dapat mengubah pengajuan order.', 403);
    }

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const id = Number(body.id);
    if (!Number.isFinite(id)) return jsonError('id wajib diisi.');

    const existingRows = await db.select().from(pengajuanOrder).where(eq(pengajuanOrder.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) return jsonError('Pengajuan order tidak ditemukan.', 404);

    const action = String(body.action ?? '').trim().toLowerCase();
    const actor = session.namaLengkap || session.username;
    const now = new Date();

    // Approval actions (managerial only)
    if (action === 'approve' || action === 'reject' || action === 'cancel') {
      if (!canManageUsers(session.role)) {
        return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat melakukan approval/pembatalan PO.', 403);
      }

      if (action === 'approve') {
        if (existing.status === 'CANCELLED' || existing.status === 'COMPLETED') {
          return jsonError('PO dengan status ini tidak dapat disetujui.');
        }
        const updated = await db
          .update(pengajuanOrder)
          .set({ status: 'APPROVED', approvedBy: actor, approvedAt: now, alasanTolak: null })
          .where(eq(pengajuanOrder.id, id))
          .returning(selectFields);
        return NextResponse.json({ ok: true, entity, row: updated[0] ? mapRow(updated[0]) : null });
      }

      if (action === 'reject') {
        const alasan = String(body.alasanTolak ?? '').trim();
        if (!alasan) return jsonError('Alasan penolakan wajib diisi.');
        if (existing.status === 'CANCELLED' || existing.status === 'COMPLETED') {
          return jsonError('PO dengan status ini tidak dapat ditolak.');
        }
        const updated = await db
          .update(pengajuanOrder)
          .set({ status: 'REJECTED', approvedBy: actor, approvedAt: now, alasanTolak: alasan })
          .where(eq(pengajuanOrder.id, id))
          .returning(selectFields);
        return NextResponse.json({ ok: true, entity, row: updated[0] ? mapRow(updated[0]) : null });
      }

      // cancel
      const updated = await db
        .update(pengajuanOrder)
        .set({ status: 'CANCELLED' })
        .where(eq(pengajuanOrder.id, id))
        .returning(selectFields);
      return NextResponse.json({ ok: true, entity, row: updated[0] ? mapRow(updated[0]) : null });
    }

    // Update realisasi / detail (non-viewer). Keep legacy status support.
    const qtyOrder = toNum(existing.qtyOrder);
    const nextQtyTerealisasi = body.qtyTerealisasi !== undefined ? normalizeNumber(body.qtyTerealisasi, NaN) : toNum(existing.qtyTerealisasi);
    if (!Number.isFinite(nextQtyTerealisasi) || nextQtyTerealisasi < 0) return jsonError('qtyTerealisasi tidak valid.');

    const nextHargaSatuanRaw = body.hargaSatuan !== undefined
      ? (body.hargaSatuan === '' || body.hargaSatuan === null ? 0 : normalizeNumber(body.hargaSatuan, NaN))
      : toNum(existing.hargaSatuan);
    if (!Number.isFinite(nextHargaSatuanRaw) || nextHargaSatuanRaw < 0) return jsonError('hargaSatuan tidak valid (harus >= 0).');
    const nextHargaSatuan = Math.round((nextHargaSatuanRaw + Number.EPSILON) * 100) / 100;
    const nextTotalNilai = Math.round((qtyOrder * nextHargaSatuan + Number.EPSILON) * 100) / 100;

    let nextStatus = normalizeStatus(body.status);
    if (!nextStatus) {
      // preserve current status when it's an approval-state unless caller explicitly updates status;
      // auto-derive only for legacy/progress flow.
      const current = normalizeStatus(existing.status);
      if (current === 'PENDING_APPROVAL' || current === 'APPROVED' || current === 'REJECTED') {
        nextStatus = current;
      } else {
        if (nextQtyTerealisasi <= 0) nextStatus = 'ON_PROGRESS';
        else if (nextQtyTerealisasi < qtyOrder) nextStatus = 'PARTIAL';
        else nextStatus = 'COMPLETED';
      }
    }

    // Non-managerial users cannot set approval statuses via generic update.
    if (!canManageUsers(session.role) && (nextStatus === 'APPROVED' || nextStatus === 'REJECTED')) {
      return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat menetapkan status approval.', 403);
    }

    const updated = await db
      .update(pengajuanOrder)
      .set({
        qtyTerealisasi: String(nextQtyTerealisasi),
        hargaSatuan: String(nextHargaSatuan),
        totalNilai: String(nextTotalNilai),
        status: nextStatus,
        catatan: body.catatan !== undefined ? (String(body.catatan ?? '').trim() || null) : existing.catatan,
        estimasiTiba: body.estimasiTiba !== undefined ? normalizeDateToWitaIso(body.estimasiTiba) : existing.estimasiTiba,
        perihal: body.perihal !== undefined ? (String(body.perihal ?? '').trim() || null) : existing.perihal,
      })
      .where(eq(pengajuanOrder.id, id))
      .returning(selectFields);

    const row = updated[0];
    return NextResponse.json({ ok: true, entity, row: row ? mapRow(row) : null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[procurement] PATCH failed:', error);
    return NextResponse.json(
      { ok: false, error: 'Gagal memperbarui pengajuan order.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
