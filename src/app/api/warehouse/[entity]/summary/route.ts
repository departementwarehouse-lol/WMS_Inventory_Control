import { and, gte, lte, ne, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { inboundLog, masterBarang, outboundLog, stockOpname } from '@/db/schema/warehouse';
import { WITA_TIME_ZONE } from '@/lib/normalize';
import { getStockStatus, monthRange } from '@/lib/warehouse';
import { requireWarehouseContext } from '@/lib/warehouse-api';

function getWitaYearMonth(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: WITA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? String(now.getUTCFullYear());
  const m = parts.find((p) => p.type === 'month')?.value ?? String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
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
    const month = /^\d{4}-\d{2}$/.test(url.searchParams.get('month') || '')
      ? (url.searchParams.get('month') as string)
      : getWitaYearMonth();
    const { start, end } = monthRange(month);

    const [barangRows, inboundAgg, outboundAgg, opnameAgg, inboundMonthRows, outboundMonthRows] = await Promise.all([
      db
        .select({
          kodeBarang: masterBarang.kodeBarang,
          namaBarang: masterBarang.namaBarang,
          kategori: masterBarang.kategori,
          satuan: masterBarang.satuan,
          stokAwal: masterBarang.stokAwal,
          minStok: masterBarang.minStok,
          aktif: masterBarang.aktif,
        })
        .from(masterBarang),
      db
        .select({
          kodeBarang: inboundLog.kodeBarang,
          total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)`,
        })
        .from(inboundLog)
        .groupBy(inboundLog.kodeBarang),
      db
        .select({
          kodeBarang: outboundLog.kodeBarang,
          total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)`,
        })
        .from(outboundLog)
        .where(ne(outboundLog.status, 'CANCELLED'))
        .groupBy(outboundLog.kodeBarang),
      db
        .select({
          kodeBarang: stockOpname.kodeBarang,
          total: sql<string>`coalesce(sum(${stockOpname.selisih}), 0)`,
        })
        .from(stockOpname)
        .where(sql`${stockOpname.statusRekonsiliasi} = 'APPROVED'`)
        .groupBy(stockOpname.kodeBarang),
      db
        .select({ id: inboundLog.id })
        .from(inboundLog)
        .where(and(gte(inboundLog.tanggal, start), lte(inboundLog.tanggal, end))),
      db
        .select({ noDo: outboundLog.noDo })
        .from(outboundLog)
        .where(and(gte(outboundLog.tanggalOrder, start), lte(outboundLog.tanggalOrder, end), ne(outboundLog.status, 'CANCELLED'))),
    ]);

    const inboundMap = new Map(inboundAgg.map((r) => [r.kodeBarang, Number(r.total) || 0]));
    const outboundMap = new Map(outboundAgg.map((r) => [r.kodeBarang, Number(r.total) || 0]));
    const opnameMap = new Map(opnameAgg.map((r) => [r.kodeBarang, Number(r.total) || 0]));

    const stock = barangRows.map((row) => {
      const stokAwal = Number(row.stokAwal) || 0;
      const minStok = Number(row.minStok) || 0;
      const totalInbound = inboundMap.get(row.kodeBarang) || 0;
      const totalOutbound = outboundMap.get(row.kodeBarang) || 0;
      const penyesuaian = opnameMap.get(row.kodeBarang) || 0;
      const saldo = stokAwal + totalInbound - totalOutbound + penyesuaian;
      const status = getStockStatus(saldo, minStok);
      return {
        kodeBarang: row.kodeBarang,
        namaBarang: row.namaBarang,
        kategori: row.kategori,
        satuan: row.satuan,
        stokAwal,
        minStok,
        totalInboundLolosQc: totalInbound,
        totalOutboundNonCancelled: totalOutbound,
        penyesuaianOpnameApproved: penyesuaian,
        saldo,
        status,
        aktif: row.aktif,
      };
    });

    const activeStock = stock.filter((s) => s.aktif);
    const totalSkuAktif = activeStock.length;
    const jumlahMenipis = activeStock.filter((s) => s.status === 'MENIPIS').length;
    const jumlahHabis = activeStock.filter((s) => s.status === 'HABIS').length;
    const totalInboundBulanBerjalan = inboundMonthRows.length;
    const totalDoBulanBerjalan = new Set(outboundMonthRows.map((r) => r.noDo)).size;

    return NextResponse.json({
      ok: true,
      entity,
      period: { month },
      summary: {
        totalSkuAktif,
        jumlahMenipis,
        jumlahHabis,
        totalDoBulanBerjalan,
        totalInboundBulanBerjalan,
      },
      stock,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal memuat summary gudang.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
