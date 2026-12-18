import { and, asc, gte, lte, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { inboundLog, masterBarang, outboundLog, pengajuanOrder, stockOpname } from '@/db/schema/warehouse';
import { computeFifoLayers } from '@/lib/fifo';
import { getTodayWitaIso, isIsoDateString, monthRange, normalizeMonthFilter } from '@/lib/warehouse';
import { requireWarehouseContext } from '@/lib/warehouse-api';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

const INBOUND_ACCEPTED_SQL = sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'RECEIVED', 'PUTAWAY COMPLETED')`;
const OUTBOUND_DEDUCTED_SQL = sql`upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED', 'DELIVERED')`;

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
    const allDates = String(url.searchParams.get('allDates') || '').toLowerCase() === 'true';
    const fromRaw = (url.searchParams.get('from') || '').trim();
    const toRaw = (url.searchParams.get('to') || '').trim();
    if (fromRaw && !isIsoDateString(fromRaw)) {
      return NextResponse.json({ ok: false, error: 'Parameter from tidak valid. Gunakan YYYY-MM-DD.' }, { status: 400 });
    }
    if (toRaw && !isIsoDateString(toRaw)) {
      return NextResponse.json({ ok: false, error: 'Parameter to tidak valid. Gunakan YYYY-MM-DD.' }, { status: 400 });
    }
    if (fromRaw && toRaw && fromRaw > toRaw) {
      return NextResponse.json({ ok: false, error: 'Parameter tanggal tidak valid (from harus <= to).' }, { status: 400 });
    }

    const monthBounds = month && !(allDates && !fromRaw && !toRaw) ? monthRange(month) : null;
    const start = fromRaw || monthBounds?.start || null;
    const end = toRaw || monthBounds?.end || null;

    const dateConds = (col: any) => {
      const arr: any[] = [];
      if (start) arr.push(gte(col, start));
      if (end) arr.push(lte(col, end));
      return arr;
    };
    const whereOf = (arr: any[]) => (arr.length > 0 ? and(...arr) : undefined);

    const inboundWhere = whereOf(dateConds(inboundLog.tanggal));
    const outboundWhere = whereOf(dateConds(outboundLog.tanggalOrder));
    const opnameWhere = whereOf(dateConds(stockOpname.tanggalSo));
    const procurementWhere = whereOf(dateConds(pengajuanOrder.tanggalPengajuan));

    const deliveredGroup = db
      .select({
        noDo: outboundLog.noDo,
        maxSelisih: sql<number | null>`max(${outboundLog.selisihHari})`.as('max_selisih'),
      })
      .from(outboundLog)
      .where(whereOf([...dateConds(outboundLog.tanggalOrder), sql`upper(trim(${outboundLog.status})) = 'DELIVERED'`]))
      .groupBy(outboundLog.noDo)
      .as('delivered_group');

    const cutoff = end || getTodayWitaIso();

    const [inboundAgg, outboundAgg, otdRows, opnameAgg, procurementAgg, barangRows, fifoInboundRows, fifoOutboundRows] = await Promise.all([
      // Inbound & QC
      db
        .select({
          total: sql<number>`count(*)::int`,
          pendingQc: sql<number>`(count(*) filter (where upper(trim(${inboundLog.statusQc})) = 'PENDING_QC'))::int`,
          passed: sql<number>`(count(*) filter (where upper(trim(${inboundLog.statusQc})) = 'PASSED'))::int`,
          rejected: sql<number>`(count(*) filter (where upper(trim(${inboundLog.statusQc})) = 'REJECTED'))::int`,
          totalQty: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)`,
        })
        .from(inboundLog)
        .where(inboundWhere),
      // Outbound per No DO unik
      db
        .select({
          totalDo: sql<number>`count(distinct ${outboundLog.noDo})::int`,
          dalamProses: sql<number>`(count(distinct ${outboundLog.noDo}) filter (where upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED')))::int`,
          delivered: sql<number>`(count(distinct ${outboundLog.noDo}) filter (where upper(trim(${outboundLog.status})) = 'DELIVERED'))::int`,
        })
        .from(outboundLog)
        .where(outboundWhere),
      // OTD per No DO DELIVERED (MAX selisih; NULL tidak dihitung)
      db
        .select({
          otdOnTime: sql<number>`(count(*) filter (where ${deliveredGroup.maxSelisih} <= 0))::int`,
          otdDelay: sql<number>`(count(*) filter (where ${deliveredGroup.maxSelisih} > 0))::int`,
        })
        .from(deliveredGroup),
      // Stock Opname
      db
        .select({
          total: sql<number>`count(*)::int`,
          open: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'OPEN'))::int`,
          approved: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'))::int`,
          cancelled: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'CANCELLED'))::int`,
          totalSelisihApproved: sql<string>`coalesce(sum(${stockOpname.selisih}) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'), 0)`,
        })
        .from(stockOpname)
        .where(opnameWhere),
      // Procurement
      db
        .select({
          total: sql<number>`count(*)::int`,
          pending: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) = 'PENDING_APPROVAL'))::int`,
          approved: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) = 'APPROVED'))::int`,
          ordered: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) in ('ON_PROGRESS', 'PARTIAL')))::int`,
          received: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) = 'COMPLETED'))::int`,
          rejected: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) = 'REJECTED'))::int`,
        })
        .from(pengajuanOrder)
        .where(procurementWhere),
      // Valuasi FIFO (histori s.d. cutoff)
      db
        .select({ kodeBarang: masterBarang.kodeBarang, hppSatuan: masterBarang.hppSatuan, stokAwal: masterBarang.stokAwal, aktif: masterBarang.aktif })
        .from(masterBarang),
      db
        .select({
          kodeBarang: inboundLog.kodeBarang,
          id: inboundLog.id,
          tanggal: inboundLog.tanggal,
          noDokumen: inboundLog.noDokumen,
          qtyLolosQc: inboundLog.qtyLolosQc,
          hargaSatuan: inboundLog.hargaSatuan,
        })
        .from(inboundLog)
        .where(and(INBOUND_ACCEPTED_SQL, lte(inboundLog.tanggal, cutoff)))
        .orderBy(asc(inboundLog.tanggal), asc(inboundLog.id)),
      db
        .select({
          kodeBarang: outboundLog.kodeBarang,
          id: outboundLog.id,
          tanggal: outboundLog.tanggalOrder,
          qty: outboundLog.qty,
        })
        .from(outboundLog)
        .where(and(OUTBOUND_DEDUCTED_SQL, lte(outboundLog.tanggalOrder, cutoff)))
        .orderBy(asc(outboundLog.tanggalOrder), asc(outboundLog.id)),
    ]);

    const inboundRow = inboundAgg[0];
    const outboundRow = outboundAgg[0];
    const otdRow = otdRows[0];
    const opnameRow = opnameAgg[0];
    const procurementRow = procurementAgg[0];

    const otdOnTime = toNum(otdRow?.otdOnTime);
    const otdDelay = toNum(otdRow?.otdDelay);
    const otdDenom = otdOnTime + otdDelay;

    const fifoInboundBySku = new Map<string, Array<{ id: number; tanggal: string; noDokumen: string; qtyLolosQc: number; hargaSatuan: number }>>();
    for (const r of fifoInboundRows) {
      const arr = fifoInboundBySku.get(r.kodeBarang) ?? [];
      arr.push({ id: r.id, tanggal: r.tanggal, noDokumen: r.noDokumen, qtyLolosQc: toNum(r.qtyLolosQc), hargaSatuan: toNum(r.hargaSatuan) });
      fifoInboundBySku.set(r.kodeBarang, arr);
    }
    const fifoOutboundBySku = new Map<string, Array<{ id: number; tanggal: string; qty: number }>>();
    for (const r of fifoOutboundRows) {
      const arr = fifoOutboundBySku.get(r.kodeBarang) ?? [];
      arr.push({ id: r.id, tanggal: r.tanggal, qty: toNum(r.qty) });
      fifoOutboundBySku.set(r.kodeBarang, arr);
    }

    let totalSku = 0;
    let totalQty = 0;
    let totalNilaiFifo = 0;
    for (const b of barangRows) {
      if (!b.aktif) continue;
      totalSku += 1;
      const fifo = computeFifoLayers({
        stokAwal: toNum(b.stokAwal),
        fallbackHpp: toNum(b.hppSatuan),
        inboundLots: fifoInboundBySku.get(b.kodeBarang) || [],
        outboundEvents: fifoOutboundBySku.get(b.kodeBarang) || [],
      });
      totalQty += fifo.totalQtySisa;
      totalNilaiFifo += fifo.totalNilaiSisaFifo;
    }

    return NextResponse.json({
      ok: true,
      entity,
      period: { month, from: start, to: end, allDates },
      inbound: {
        total: toNum(inboundRow?.total),
        pendingQc: toNum(inboundRow?.pendingQc),
        passed: toNum(inboundRow?.passed),
        rejected: toNum(inboundRow?.rejected),
        totalQty: toNum(inboundRow?.totalQty),
      },
      outbound: {
        totalDo: toNum(outboundRow?.totalDo),
        dalamProses: toNum(outboundRow?.dalamProses),
        delivered: toNum(outboundRow?.delivered),
        otdOnTime,
        otdDelay,
        otdPercent: otdDenom > 0 ? Math.round((otdOnTime / otdDenom) * 100) : 0,
      },
      opname: {
        total: toNum(opnameRow?.total),
        open: toNum(opnameRow?.open),
        approved: toNum(opnameRow?.approved),
        cancelled: toNum(opnameRow?.cancelled),
        totalSelisihApproved: toNum(opnameRow?.totalSelisihApproved),
      },
      procurement: {
        total: toNum(procurementRow?.total),
        pending: toNum(procurementRow?.pending),
        approved: toNum(procurementRow?.approved),
        ordered: toNum(procurementRow?.ordered),
        received: toNum(procurementRow?.received),
        rejected: toNum(procurementRow?.rejected),
      },
      stok: {
        totalSku,
        totalQty,
        totalNilaiFifo,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[reports] GET failed:', error);
    return NextResponse.json(
      { ok: false, error: 'Gagal memuat laporan terpadu.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
