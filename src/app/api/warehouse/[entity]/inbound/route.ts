import { and, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { inboundLog, masterBarang, pengajuanOrder, pengajuanOrderItems } from '@/db/schema/warehouse';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso, isIsoDateString, monthRange, normalizeMonthFilter } from '@/lib/warehouse';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function isViewer(role: unknown): boolean {
  return String(role ?? '').trim().toUpperCase() === 'VIEWER';
}

const ALLOWED_QC_STATUS = ['PENDING_QC', 'PENDING_PUTAWAY', 'RECEIVED', 'PASSED', 'PARTIAL', 'REJECTED', 'PUTAWAY_COMPLETED'] as const;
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

    const fromRaw = (url.searchParams.get('from') || '').trim();
    const toRaw = (url.searchParams.get('to') || '').trim();
    if (fromRaw && !isIsoDateString(fromRaw)) return jsonError('Parameter from tidak valid. Gunakan YYYY-MM-DD.');
    if (toRaw && !isIsoDateString(toRaw)) return jsonError('Parameter to tidak valid. Gunakan YYYY-MM-DD.');
    if (fromRaw && toRaw && fromRaw > toRaw) return jsonError('Parameter tanggal tidak valid (from harus <= to).');

    const monthBounds = month ? monthRange(month) : null;
    const start = fromRaw || monthBounds?.start || null;
    const end = toRaw || monthBounds?.end || null;

    const rawStatus = (url.searchParams.get('status') || '').trim().toUpperCase();
    let statusFilter: string | null = null;
    const specialStatus = rawStatus === 'PUTAWAY_QUEUE' || rawStatus === 'KARANTINA';
    if (rawStatus && rawStatus !== 'ALL') {
      if (!specialStatus && !(ALLOWED_QC_STATUS as readonly string[]).includes(rawStatus)) {
        return jsonError('Parameter status tidak valid. Gunakan ALL, PENDING_QC, PENDING_PUTAWAY, RECEIVED, PASSED, PARTIAL, REJECTED, PUTAWAY_QUEUE, atau KARANTINA.');
      }
      statusFilter = rawStatus;
    }

    // Filter tanggal dipakai untuk rows DAN agregat (counts/KPI) agar badge akurat.
    const dateConditions = [] as any[];
    if (start) dateConditions.push(gte(inboundLog.tanggal, start));
    if (end) dateConditions.push(lte(inboundLog.tanggal, end));
    const dateWhere = dateConditions.length > 0 ? and(...dateConditions) : undefined;

    const conditions = [...dateConditions];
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
    if (statusFilter === 'PUTAWAY_QUEUE') {
      conditions.push(or(eq(inboundLog.statusQc, 'PENDING_QC'), eq(inboundLog.statusQc, 'PENDING_PUTAWAY')));
    } else if (statusFilter === 'KARANTINA') {
      conditions.push(or(eq(inboundLog.statusQc, 'PARTIAL'), eq(inboundLog.statusQc, 'REJECTED'), sql`${inboundLog.qtyReject} > 0`));
    } else if (statusFilter) {
      conditions.push(eq(inboundLog.statusQc, statusFilter));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
    const [rows, statusGroups, kpiRows] = await Promise.all([
      db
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
        .limit(limit),
      // Counts lintas status (tanpa limit/status/q) agar badge semua tab akurat.
      db
        .select({ statusQc: inboundLog.statusQc, total: sql<number>`count(*)::int` })
        .from(inboundLog)
        .where(dateWhere)
        .groupBy(inboundLog.statusQc),
      db
        .select({
          totalLolosQc: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)`,
          totalReject: sql<string>`coalesce(sum(${inboundLog.qtyReject}), 0)`,
          totalSupplier: sql<number>`count(distinct ${inboundLog.supplier})::int`,
        })
        .from(inboundLog)
        .where(dateWhere),
    ]);

    const counts = { PENDING_QC: 0, PENDING_PUTAWAY: 0, RECEIVED: 0, PASSED: 0, PARTIAL: 0, REJECTED: 0, PUTAWAY_QUEUE: 0, KARANTINA: 0, ALL: 0 };
    for (const g of statusGroups) {
      const key = String(g.statusQc || '').toUpperCase();
      const total = toNum(g.total);
      counts.ALL += total;
      if (key === 'PENDING_QC' || key === 'PENDING_PUTAWAY' || key === 'RECEIVED' || key === 'PASSED' || key === 'PARTIAL' || key === 'REJECTED') {
        (counts as any)[key] += total;
      }
    }
    counts.PUTAWAY_QUEUE = counts.PENDING_QC + counts.PENDING_PUTAWAY;
    // Karantina: PARTIAL/REJECTED atau qty_reject > 0 (tambahan dihitung terpisah).
    const karantinaExtra = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(inboundLog)
      .where(dateWhere ? and(dateWhere, sql`${inboundLog.qtyReject} > 0`, sql`upper(trim(${inboundLog.statusQc})) not in ('PARTIAL','REJECTED')`) : and(sql`${inboundLog.qtyReject} > 0`, sql`upper(trim(${inboundLog.statusQc})) not in ('PARTIAL','REJECTED')`));
    counts.KARANTINA = counts.PARTIAL + counts.REJECTED + toNum(karantinaExtra[0]?.total);
    const kpi = {
      pendingQc: counts.PUTAWAY_QUEUE,
      totalLolosQc: toNum(kpiRows[0]?.totalLolosQc),
      totalReject: toNum(kpiRows[0]?.totalReject),
      totalSupplier: toNum(kpiRows[0]?.totalSupplier),
    };

    return NextResponse.json({
      ok: true,
      entity,
      filters: { month, from: start, to: end, q, status: statusFilter },
      kpi,
      counts,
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
    const statusQc = normalizeQcStatus(body.statusQc) ?? (qtyReject > 0 ? 'PARTIAL' : 'PASSED');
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

    const hasExplicitStatus = body.statusQc !== undefined && body.statusQc !== null && body.statusQc !== '';
    const explicitStatus = hasExplicitStatus ? normalizeQcStatus(body.statusQc) : null;
    if (hasExplicitStatus && !explicitStatus) return jsonError('statusQc tidak valid.');

    const qtyDiterima = normalizeNumber(body.qtyDiterima, NaN);
    // Tahap RCV (RECEIVED): qty lolos QC boleh kosong / 0 karena stok baru bertambah setelah QC selesai.
    const qtyLolosQcRaw = body.qtyLolosQc;
    const qtyLolosQcEmpty = qtyLolosQcRaw === undefined || qtyLolosQcRaw === null || String(qtyLolosQcRaw).trim() === '';
    const qtyLolosQc = qtyLolosQcEmpty && explicitStatus === 'RECEIVED' ? 0 : normalizeNumber(qtyLolosQcRaw, NaN);
    const qtyReject = normalizeNumber(body.qtyReject, 0);
    if (!Number.isFinite(qtyDiterima) || qtyDiterima < 0) return jsonError('qtyDiterima tidak valid.');
    if (!Number.isFinite(qtyLolosQc) || qtyLolosQc < 0) return jsonError('qtyLolosQc tidak valid.');
    if (!Number.isFinite(qtyReject) || qtyReject < 0) return jsonError('qtyReject tidak valid.');

    const statusQc = explicitStatus ?? (qtyDiterima > 0 ? (qtyReject > 0 ? 'PARTIAL' : 'PASSED') : 'PENDING_QC');
    const allowQtyAdjustment = body.allowQtyAdjustment === true;
    const splitQcRemainder = body.splitQcRemainder === true;
    const processedQty = qtyLolosQc + qtyReject;
    const existingStatus = String(existing.statusQc ?? '').trim().toUpperCase();
    const existingQtyDiterima = toNum(existing.qtyDiterima);
    const shouldSplitQc = splitQcRemainder
      && existingStatus === 'RECEIVED'
      && ['PASSED', 'PARTIAL', 'REJECTED', 'PUTAWAY_COMPLETED'].includes(statusQc)
      && processedQty > 0
      && processedQty < existingQtyDiterima;
    const isQtyAdjusted = allowQtyAdjustment && !shouldSplitQc && Math.abs(processedQty - qtyDiterima) > 0.0001;

    if (!shouldSplitQc && !isQtyAdjusted && processedQty > qtyDiterima + 0.0001) {
      return jsonError('qtyLolosQc + qtyReject tidak boleh melebihi qtyDiterima. Aktifkan allowQtyAdjustment untuk selisih kirim.');
    }
    if (isQtyAdjusted && !String(body.catatan ?? '').trim()) {
      return jsonError('Catatan wajib diisi saat qty diterima disesuaikan (kurang / lebih kirim).');
    }

    const tanggal = normalizeDateToWitaIso(body.tanggal) || existing.tanggal;
    const pic = String(body.pic ?? '').trim() || session.namaLengkap || session.username;
    const catatan = body.catatan !== undefined ? (String(body.catatan ?? '').trim() || null) : existing.catatan;

    // Split RCV (penerimaan bertahap): bila qty diterima lebih kecil dari target, sisa target dibuat sebagai antrean baru.
    const splitRemainder = body.splitRemainder === true;
    const targetQty = existing.qtyTarget === null || existing.qtyTarget === undefined ? null : toNum(existing.qtyTarget);
    const shouldSplit = statusQc === 'RECEIVED'
      && (existingStatus === 'PENDING_QC' || splitRemainder)
      && qtyDiterima > 0
      && targetQty !== null
      && targetQty > 0
      && qtyDiterima < targetQty;
    let sisaQty = shouldSplit && targetQty !== null ? targetQty - qtyDiterima : 0;
    const isRcvReceive = statusQc === 'RECEIVED' && existingStatus === 'PENDING_QC';
    // RECEIVED dianggap sudah masuk stok aktif: qty lolos QC memakai qty diterima (reject 0).
    const effectiveQtyLolosQc = shouldSplit || isRcvReceive ? qtyDiterima : qtyLolosQc;
    const effectiveQtyReject = shouldSplit || isRcvReceive ? 0 : qtyReject;
    const nextQtyDiterima = shouldSplitQc || isQtyAdjusted ? processedQty : qtyDiterima;

    const updated = await db
      .update(inboundLog)
      .set({
        tanggal,
        qtyDiterima: String(nextQtyDiterima),
        qtyLolosQc: String(effectiveQtyLolosQc),
        qtyReject: String(effectiveQtyReject),
        statusQc,
        pic,
        catatan,
        ...(shouldSplit ? { qtyTarget: String(qtyDiterima) } : shouldSplitQc ? { qtyTarget: String(processedQty) } : {}),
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

    let splitCreated = false;
    if (shouldSplit) {
      try {
        await db.insert(inboundLog).values({
          noDokumen: existing.noDokumen,
          tanggal,
          supplier: existing.supplier ?? null,
          kodeBarang: existing.kodeBarang,
          namaBarang: existing.namaBarang ?? null,
          qtyTarget: String(sisaQty),
          qtyDiterima: '0',
          qtyLolosQc: '0',
          qtyReject: '0',
          statusQc: 'PENDING_QC',
          hargaSatuan: String(toNum(existing.hargaSatuan)),
          pengajuanId: existing.pengajuanId,
          pengajuanItemId: existing.pengajuanItemId,
          pic: existing.pic ?? null,
          catatan: 'Sisa penerimaan bertahap dari ' + existing.noDokumen,
        });
        splitCreated = true;
      } catch (insertError) {
        // Best-effort rollback (neon-http tanpa transaksi): kembalikan baris agar target tidak hilang/duplikat.
        await db.update(inboundLog).set({
          tanggal: existing.tanggal,
          qtyTarget: existing.qtyTarget,
          qtyDiterima: existing.qtyDiterima,
          qtyLolosQc: existing.qtyLolosQc,
          qtyReject: existing.qtyReject,
          statusQc: existing.statusQc,
          pic: existing.pic,
          catatan: existing.catatan,
        }).where(eq(inboundLog.id, id));
        throw insertError;
      }
    }

    if (shouldSplitQc) {
      sisaQty = existingQtyDiterima - processedQty;
      try {
        await db.insert(inboundLog).values({
          noDokumen: existing.noDokumen,
          tanggal,
          supplier: existing.supplier ?? null,
          kodeBarang: existing.kodeBarang,
          namaBarang: existing.namaBarang ?? null,
          qtyTarget: String(sisaQty),
          qtyDiterima: String(sisaQty),
          qtyLolosQc: String(sisaQty),
          qtyReject: '0',
          statusQc: 'RECEIVED',
          hargaSatuan: String(toNum(existing.hargaSatuan)),
          pengajuanId: existing.pengajuanId,
          pengajuanItemId: existing.pengajuanItemId,
          pic: existing.pic ?? null,
          catatan: 'Sisa QC bertahap dari ' + existing.noDokumen,
        });
        splitCreated = true;
      } catch (insertError) {
        // Best-effort rollback (neon-http tanpa transaksi): kembalikan baris agar qty tidak hilang/duplikat.
        await db.update(inboundLog).set({
          tanggal: existing.tanggal,
          qtyTarget: existing.qtyTarget,
          qtyDiterima: existing.qtyDiterima,
          qtyLolosQc: existing.qtyLolosQc,
          qtyReject: existing.qtyReject,
          statusQc: existing.statusQc,
          pic: existing.pic,
          catatan: existing.catatan,
        }).where(eq(inboundLog.id, id));
        throw insertError;
      }
    }

    // Sinkronisasi realisasi PO secara berurutan (neon-http: tanpa transaksi).
    if (existing.pengajuanItemId !== null && existing.pengajuanItemId !== undefined) {
      // Akumulasi qty lolos QC dari SEMUA baris inbound milik item PO yang sama (bukan overwrite).
      // Baris RECEIVED dengan qty_lolos_qc = 0 otomatis tidak menambah realisasi.
      const realizedRows = await db
        .select({ total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` })
        .from(inboundLog)
        .where(and(
          eq(inboundLog.pengajuanItemId, existing.pengajuanItemId),
          sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'PARTIAL', 'RECEIVED', 'PUTAWAY COMPLETED')`
        ));
      const totalLolos = toNum(realizedRows[0]?.total);
      await db
        .update(pengajuanOrderItems)
        .set({ qtyTerealisasi: String(totalLolos) })
        .where(eq(pengajuanOrderItems.id, existing.pengajuanItemId));

      if (existing.pengajuanId !== null && existing.pengajuanId !== undefined) {
        const poItems = await db
          .select({ qtyTerealisasi: pengajuanOrderItems.qtyTerealisasi, qtyOrder: pengajuanOrderItems.qtyOrder })
          .from(pengajuanOrderItems)
          .where(eq(pengajuanOrderItems.pengajuanId, existing.pengajuanId));
        if (poItems.length > 0) {
          const agg = poItems.reduce((acc, it) => acc + toNum(it.qtyTerealisasi), 0);
          await db
            .update(pengajuanOrder)
            .set({ qtyTerealisasi: String(agg) })
            .where(eq(pengajuanOrder.id, existing.pengajuanId));

          // Update status PO otomatis (hanya untuk status yang sedang berjalan).
          const poRows = await db
            .select({ status: pengajuanOrder.status, qtyOrder: pengajuanOrder.qtyOrder })
            .from(pengajuanOrder)
            .where(eq(pengajuanOrder.id, existing.pengajuanId))
            .limit(1);
          const po = poRows[0];
          const currentStatus = String(po?.status || '').trim().toUpperCase();
          if (currentStatus === 'APPROVED' || currentStatus === 'ON_PROGRESS' || currentStatus === 'PARTIAL') {
            const totalOrder = poItems.reduce((acc, it) => acc + toNum(it.qtyOrder), 0) || toNum(po?.qtyOrder);
            const manageable = ['APPROVED', 'ON_PROGRESS', 'PARTIAL'];
            if (totalOrder > 0 && agg >= totalOrder) {
              await db
                .update(pengajuanOrder)
                .set({ status: 'COMPLETED' })
                .where(and(eq(pengajuanOrder.id, existing.pengajuanId), inArray(pengajuanOrder.status, manageable)));
            } else if (agg > 0) {
              await db
                .update(pengajuanOrder)
                .set({ status: 'PARTIAL' })
                .where(and(eq(pengajuanOrder.id, existing.pengajuanId), inArray(pengajuanOrder.status, manageable)));
            } else if (currentStatus === 'PARTIAL') {
              // Realisasi kembali 0 (mis. QC direset): turunkan PARTIAL ke ON_PROGRESS.
              await db
                .update(pengajuanOrder)
                .set({ status: 'ON_PROGRESS' })
                .where(and(eq(pengajuanOrder.id, existing.pengajuanId), inArray(pengajuanOrder.status, manageable)));
            }
            // agg = 0 dan status belum PARTIAL: biarkan status berjalan (APPROVED / ON_PROGRESS).
          }
        }
      }
    }

    return NextResponse.json({
      ok: true,
      entity,
      splitCreated,
      sisaQty,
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
