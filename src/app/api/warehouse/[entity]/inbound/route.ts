import { and, desc, eq, gte, ilike, lte, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { inboundLog, masterBarang, pengajuanOrder, pengajuanOrderItems } from '@/db/schema/warehouse';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso, monthRange, normalizeMonthFilter } from '@/lib/warehouse';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function isViewer(role: unknown): boolean {
  return String(role ?? '').trim().toUpperCase() === 'VIEWER';
}

const ALLOWED_QC_STATUS = ['PENDING_QC', 'PASSED', 'PARTIAL', 'REJECTED'] as const;
function normalizeQcStatus(value: unknown): string | null {
  const s = String(value ?? '').trim().toUpperCase();
  return (ALLOWED_QC_STATUS as readonly string[]).includes(s) ? s : null;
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
    const month = normalizeMonthFilter(url.searchParams.get('month'));
    const q = (url.searchParams.get('q') || '').trim();
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 100)));

    const conditions = [] as any[];
    if (month) {
      const { start, end } = monthRange(month);
      conditions.push(gte(inboundLog.tanggal, start));
      conditions.push(lte(inboundLog.tanggal, end));
    }
    if (q) {
      const like = `%${q}%`;
      conditions.push(
        or(
          ilike(inboundLog.noDokumen, like),
          ilike(inboundLog.supplier, like),
          ilike(inboundLog.kodeBarang, like),
          ilike(inboundLog.namaBarang, like),
          ilike(inboundLog.statusQc, like)
        )
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const rows = await db
      .select({
        id: inboundLog.id,
        tanggal: inboundLog.tanggal,
        noDokumen: inboundLog.noDokumen,
        supplier: inboundLog.supplier,
        kodeBarang: inboundLog.kodeBarang,
        namaBarang: inboundLog.namaBarang,
        qtyDiterima: inboundLog.qtyDiterima,
        qtyLolosQc: inboundLog.qtyLolosQc,
        qtyReject: inboundLog.qtyReject,
        statusQc: inboundLog.statusQc,
        pengajuanId: inboundLog.pengajuanId,
        pengajuanItemId: inboundLog.pengajuanItemId,
        qtyTarget: inboundLog.qtyTarget,
        hargaSatuan: inboundLog.hargaSatuan,
        pic: inboundLog.pic,
        catatan: inboundLog.catatan,
      })
      .from(inboundLog)
      .where(whereClause)
      .orderBy(desc(inboundLog.tanggal), desc(inboundLog.id))
      .limit(limit);

    return NextResponse.json({
      ok: true,
      entity,
      filters: { month, q },
      rows: rows.map((r) => ({
        ...r,
        qtyDiterima: toNum(r.qtyDiterima),
        qtyLolosQc: toNum(r.qtyLolosQc),
        qtyReject: toNum(r.qtyReject),
        qtyTarget: r.qtyTarget === null || r.qtyTarget === undefined ? null : toNum(r.qtyTarget),
        hargaSatuan: toNum(r.hargaSatuan),
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal memuat data inbound.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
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
    if (isViewer(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat menambah inbound.', 403);

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const noDokumen = String(body.noDokumen ?? '').trim();
    const kodeBarang = String(body.kodeBarang ?? '').trim();
    const supplier = String(body.supplier ?? '').trim();
    const tanggal = normalizeDateToWitaIso(body.tanggal) || getTodayWitaIso();
    const qtyDiterima = normalizeNumber(body.qtyDiterima, NaN);
    const qtyLolosQc = normalizeNumber(body.qtyLolosQc, NaN);
    const qtyReject = normalizeNumber(body.qtyReject, 0);
    const statusQc = String(body.statusQc ?? (qtyReject > 0 ? 'PARTIAL' : 'PASSED')).trim() || 'PASSED';
    const catatan = String(body.catatan ?? '').trim() || null;

    if (!noDokumen) return jsonError('noDokumen wajib diisi.');
    if (!kodeBarang) return jsonError('kodeBarang wajib diisi.');
    if (!Number.isFinite(qtyDiterima) || qtyDiterima < 0) return jsonError('qtyDiterima tidak valid.');
    if (!Number.isFinite(qtyLolosQc) || qtyLolosQc < 0) return jsonError('qtyLolosQc tidak valid.');
    if (qtyReject < 0) return jsonError('qtyReject tidak valid.');
    if (qtyLolosQc + qtyReject > qtyDiterima + 0.0001) {
      return jsonError('qtyLolosQc + qtyReject tidak boleh melebihi qtyDiterima.');
    }

    const skuRows = await db
      .select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang, aktif: masterBarang.aktif })
      .from(masterBarang)
      .where(eq(masterBarang.kodeBarang, kodeBarang))
      .limit(1);
    const sku = skuRows[0];
    if (!sku) return jsonError(`SKU ${kodeBarang} tidak ditemukan di master_barang ${entity}.`, 404);

    const namaBarang = String(body.namaBarang ?? '').trim() || sku.namaBarang;
    const pic = session.namaLengkap || session.username;

    const inserted = await db
      .insert(inboundLog)
      .values({
        noDokumen,
        tanggal,
        supplier: supplier || null,
        kodeBarang,
        namaBarang,
        qtyDiterima: String(qtyDiterima),
        qtyLolosQc: String(qtyLolosQc),
        qtyReject: String(qtyReject),
        statusQc,
        pic,
        catatan,
      })
      .returning({
        id: inboundLog.id,
        tanggal: inboundLog.tanggal,
        noDokumen: inboundLog.noDokumen,
        supplier: inboundLog.supplier,
        kodeBarang: inboundLog.kodeBarang,
        namaBarang: inboundLog.namaBarang,
        qtyDiterima: inboundLog.qtyDiterima,
        qtyLolosQc: inboundLog.qtyLolosQc,
        qtyReject: inboundLog.qtyReject,
        statusQc: inboundLog.statusQc,
        pic: inboundLog.pic,
      });

    const row = inserted[0];
    return NextResponse.json({
      ok: true,
      entity,
      row: row ? { ...row, qtyDiterima: toNum(row.qtyDiterima), qtyLolosQc: toNum(row.qtyLolosQc), qtyReject: toNum(row.qtyReject) } : null,
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal menyimpan inbound.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}

// Terima & QC inbound. Catatan: hanya status QC yang diterima summary/ledger
// (PASSED / RECEIVED / PUTAWAY_COMPLETED) yang menambah stok.
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (isViewer(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat menerima/QC inbound.', 403);

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const id = Number(body.id);
    if (!Number.isFinite(id)) return jsonError('id wajib diisi.');

    const existingRows = await db.select().from(inboundLog).where(eq(inboundLog.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) return jsonError('Data inbound tidak ditemukan.', 404);

    const qtyDiterima = normalizeNumber(body.qtyDiterima, NaN);
    const qtyLolosQc = normalizeNumber(body.qtyLolosQc, NaN);
    const qtyReject = normalizeNumber(body.qtyReject, 0);
    if (!Number.isFinite(qtyDiterima) || qtyDiterima < 0) return jsonError('qtyDiterima tidak valid.');
    if (!Number.isFinite(qtyLolosQc) || qtyLolosQc < 0) return jsonError('qtyLolosQc tidak valid.');
    if (!Number.isFinite(qtyReject) || qtyReject < 0) return jsonError('qtyReject tidak valid.');
    if (qtyLolosQc + qtyReject > qtyDiterima + 0.0001) {
      return jsonError('qtyLolosQc + qtyReject tidak boleh melebihi qtyDiterima.');
    }

    const hasExplicitStatus = body.statusQc !== undefined && body.statusQc !== null && body.statusQc !== '';
    const explicitStatus = hasExplicitStatus ? normalizeQcStatus(body.statusQc) : null;
    if (hasExplicitStatus && !explicitStatus) return jsonError('statusQc tidak valid.');
    const statusQc = explicitStatus ?? (qtyDiterima > 0 ? (qtyReject > 0 ? 'PARTIAL' : 'PASSED') : 'PENDING_QC');

    const tanggal = normalizeDateToWitaIso(body.tanggal) || existing.tanggal;
    const pic = String(body.pic ?? '').trim() || session.namaLengkap || session.username;
    const catatan = body.catatan !== undefined ? (String(body.catatan ?? '').trim() || null) : existing.catatan;

    const updated = await db
      .update(inboundLog)
      .set({
        tanggal,
        qtyDiterima: String(qtyDiterima),
        qtyLolosQc: String(qtyLolosQc),
        qtyReject: String(qtyReject),
        statusQc,
        pic,
        catatan,
      })
      .where(eq(inboundLog.id, id))
      .returning({
        id: inboundLog.id,
        tanggal: inboundLog.tanggal,
        noDokumen: inboundLog.noDokumen,
        supplier: inboundLog.supplier,
        kodeBarang: inboundLog.kodeBarang,
        namaBarang: inboundLog.namaBarang,
        qtyDiterima: inboundLog.qtyDiterima,
        qtyLolosQc: inboundLog.qtyLolosQc,
        qtyReject: inboundLog.qtyReject,
        statusQc: inboundLog.statusQc,
        pengajuanId: inboundLog.pengajuanId,
        pengajuanItemId: inboundLog.pengajuanItemId,
        qtyTarget: inboundLog.qtyTarget,
        hargaSatuan: inboundLog.hargaSatuan,
        pic: inboundLog.pic,
        catatan: inboundLog.catatan,
      });
    const row = updated[0];

    // Sinkronisasi realisasi PO secara berurutan (neon-http: tanpa transaksi).
    if (existing.pengajuanItemId !== null && existing.pengajuanItemId !== undefined) {
      await db
        .update(pengajuanOrderItems)
        .set({ qtyTerealisasi: String(qtyLolosQc) })
        .where(eq(pengajuanOrderItems.id, existing.pengajuanItemId));

      if (existing.pengajuanId !== null && existing.pengajuanId !== undefined) {
        const poItems = await db
          .select({ qtyTerealisasi: pengajuanOrderItems.qtyTerealisasi })
          .from(pengajuanOrderItems)
          .where(eq(pengajuanOrderItems.pengajuanId, existing.pengajuanId));
        if (poItems.length > 0) {
          const agg = poItems.reduce((acc, it) => acc + toNum(it.qtyTerealisasi), 0);
          await db
            .update(pengajuanOrder)
            .set({ qtyTerealisasi: String(agg) })
            .where(eq(pengajuanOrder.id, existing.pengajuanId));
        }
      }
    }

    return NextResponse.json({
      ok: true,
      entity,
      row: row
        ? {
            ...row,
            qtyDiterima: toNum(row.qtyDiterima),
            qtyLolosQc: toNum(row.qtyLolosQc),
            qtyReject: toNum(row.qtyReject),
            qtyTarget: row.qtyTarget === null ? null : toNum(row.qtyTarget),
            hargaSatuan: toNum(row.hargaSatuan),
          }
        : null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[inbound] PATCH failed:', error);
    return NextResponse.json(
      { ok: false, error: 'Gagal menyimpan Terima & QC inbound.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
