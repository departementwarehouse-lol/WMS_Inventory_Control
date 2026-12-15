import { and, desc, eq, ilike, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { masterBarang, pengajuanOrder } from '@/db/schema/warehouse';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso } from '@/lib/warehouse';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

const ALLOWED_STATUS = ['ON_PROGRESS', 'PARTIAL', 'COMPLETED', 'CANCELLED'] as const;
type ProcurementStatus = (typeof ALLOWED_STATUS)[number];

function normalizeStatus(value: unknown): ProcurementStatus | null {
  const s = String(value ?? '').trim().toUpperCase();
  return (ALLOWED_STATUS as readonly string[]).includes(s) ? (s as ProcurementStatus) : null;
}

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
      conditions.push(or(ilike(pengajuanOrder.noPoSupplier, like), ilike(pengajuanOrder.supplier, like), ilike(pengajuanOrder.kodeBarang, like), ilike(pengajuanOrder.namaBarang, like)));
    }

    const whereClause = conditions.length === 0 ? undefined : and(...conditions);

    const rows = await db
      .select({
        id: pengajuanOrder.id,
        noPoSupplier: pengajuanOrder.noPoSupplier,
        tanggalPengajuan: pengajuanOrder.tanggalPengajuan,
        supplier: pengajuanOrder.supplier,
        kodeBarang: pengajuanOrder.kodeBarang,
        namaBarang: pengajuanOrder.namaBarang,
        qtyOrder: pengajuanOrder.qtyOrder,
        qtyTerealisasi: pengajuanOrder.qtyTerealisasi,
        estimasiTiba: pengajuanOrder.estimasiTiba,
        status: pengajuanOrder.status,
        catatan: pengajuanOrder.catatan,
      })
      .from(pengajuanOrder)
      .where(whereClause)
      .orderBy(desc(pengajuanOrder.tanggalPengajuan), desc(pengajuanOrder.id))
      .limit(limit);

    return NextResponse.json({
      ok: true,
      entity,
      filters: { q, status: statusFilter },
      rows: rows.map((r) => ({ ...r, qtyOrder: toNum(r.qtyOrder), qtyTerealisasi: toNum(r.qtyTerealisasi) })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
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
    const { db, entity } = ctx;

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const noPoSupplier = String(body.noPoSupplier ?? '').trim();
    const supplier = String(body.supplier ?? '').trim();
    const kodeBarang = String(body.kodeBarang ?? '').trim();
    const qtyOrder = normalizeNumber(body.qtyOrder, NaN);
    const tanggalPengajuan = normalizeDateToWitaIso(body.tanggalPengajuan) || getTodayWitaIso();
    const estimasiTiba = normalizeDateToWitaIso(body.estimasiTiba);
    const catatan = String(body.catatan ?? '').trim() || null;

    if (!noPoSupplier) return jsonError('noPoSupplier wajib diisi.');
    if (!kodeBarang) return jsonError('kodeBarang wajib diisi.');
    if (!Number.isFinite(qtyOrder) || qtyOrder <= 0) return jsonError('qtyOrder harus lebih dari 0.');

    const skuRows = await db
      .select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang })
      .from(masterBarang)
      .where(eq(masterBarang.kodeBarang, kodeBarang))
      .limit(1);
    const sku = skuRows[0];
    if (!sku) return jsonError(`SKU ${kodeBarang} tidak ditemukan.`, 404);

    const namaBarang = String(body.namaBarang ?? '').trim() || sku.namaBarang;

    const inserted = await db.insert(pengajuanOrder).values({
      noPoSupplier,
      tanggalPengajuan,
      supplier: supplier || null,
      kodeBarang,
      namaBarang,
      qtyOrder: String(qtyOrder),
      qtyTerealisasi: '0',
      estimasiTiba,
      status: 'ON_PROGRESS',
      catatan,
    }).returning({
      id: pengajuanOrder.id,
      noPoSupplier: pengajuanOrder.noPoSupplier,
      tanggalPengajuan: pengajuanOrder.tanggalPengajuan,
      supplier: pengajuanOrder.supplier,
      kodeBarang: pengajuanOrder.kodeBarang,
      namaBarang: pengajuanOrder.namaBarang,
      qtyOrder: pengajuanOrder.qtyOrder,
      qtyTerealisasi: pengajuanOrder.qtyTerealisasi,
      estimasiTiba: pengajuanOrder.estimasiTiba,
      status: pengajuanOrder.status,
    });

    const row = inserted[0];
    return NextResponse.json({
      ok: true,
      entity,
      row: row ? { ...row, qtyOrder: toNum(row.qtyOrder), qtyTerealisasi: toNum(row.qtyTerealisasi) } : null,
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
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
    const { db, entity } = ctx;

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const id = Number(body.id);
    if (!Number.isFinite(id)) return jsonError('id wajib diisi.');

    const existingRows = await db.select().from(pengajuanOrder).where(eq(pengajuanOrder.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) return jsonError('Pengajuan order tidak ditemukan.', 404);

    const qtyTerealisasi = body.qtyTerealisasi !== undefined ? normalizeNumber(body.qtyTerealisasi, NaN) : toNum(existing.qtyTerealisasi);
    if (!Number.isFinite(qtyTerealisasi) || qtyTerealisasi < 0) return jsonError('qtyTerealisasi tidak valid.');

    let status = normalizeStatus(body.status);
    if (!status) {
      // auto-derive when status not explicitly provided
      const qtyOrder = toNum(existing.qtyOrder);
      if (qtyTerealisasi <= 0) status = 'ON_PROGRESS';
      else if (qtyTerealisasi < qtyOrder) status = 'PARTIAL';
      else status = 'COMPLETED';
    }

    const updated = await db.update(pengajuanOrder).set({
      qtyTerealisasi: String(qtyTerealisasi),
      status,
      catatan: body.catatan !== undefined ? (String(body.catatan ?? '').trim() || null) : existing.catatan,
      estimasiTiba: body.estimasiTiba !== undefined ? normalizeDateToWitaIso(body.estimasiTiba) : existing.estimasiTiba,
    }).where(eq(pengajuanOrder.id, id)).returning({
      id: pengajuanOrder.id,
      noPoSupplier: pengajuanOrder.noPoSupplier,
      qtyOrder: pengajuanOrder.qtyOrder,
      qtyTerealisasi: pengajuanOrder.qtyTerealisasi,
      status: pengajuanOrder.status,
      estimasiTiba: pengajuanOrder.estimasiTiba,
    });

    const row = updated[0];
    return NextResponse.json({
      ok: true,
      entity,
      row: row ? { ...row, qtyOrder: toNum(row.qtyOrder), qtyTerealisasi: toNum(row.qtyTerealisasi) } : null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal memperbarui pengajuan order.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
