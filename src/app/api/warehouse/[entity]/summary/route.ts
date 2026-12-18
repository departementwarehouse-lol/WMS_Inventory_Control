import { and, asc, eq, gte, lt, lte, ne, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { inboundLog, masterBarang, outboundLog, stockOpname } from '@/db/schema/warehouse';
import { computeFifoLayers } from '@/lib/fifo';
import { WITA_TIME_ZONE } from '@/lib/normalize';
import { getStockStatus, monthRange, normalizeDateRange } from '@/lib/warehouse';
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

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

// Inbound diterima/lolos QC (case-insensitive), kompatibel data lama.
const INBOUND_ACCEPTED_SQL = sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'RECEIVED', 'PUTAWAY COMPLETED')`;
// Outbound yang benar-benar keluar gudang (stok berkurang mulai PICKED).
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
    const fallbackMonth = getWitaYearMonth();
    const range = normalizeDateRange(
      {
        month: url.searchParams.get('month'),
        from: url.searchParams.get('from'),
        to: url.searchParams.get('to'),
      },
      fallbackMonth
    );
    if (!range) {
      return NextResponse.json(
        { ok: false, error: 'Parameter tanggal tidak valid. Gunakan month=YYYY-MM dan/atau from/to=YYYY-MM-DD (from <= to).' },
        { status: 400 }
      );
    }
    const { month, from, to } = range;
    const { start: monthStart, end: monthEnd } = monthRange(month);

    const [barangRows, inboundBefore, inboundInRange, outboundBefore, outboundInRange, inboundMonthRows, outboundMonthRows, fifoInboundRows, fifoOutboundRows, pendingQcRows, activeDoRows, openOpnameRows, opnameAdjRows] = await Promise.all([
      db
        .select({
          kodeBarang: masterBarang.kodeBarang,
          namaBarang: masterBarang.namaBarang,
          kategori: masterBarang.kategori,
          satuan: masterBarang.satuan,
          stokAwal: masterBarang.stokAwal,
          minStok: masterBarang.minStok,
          hppSatuan: masterBarang.hppSatuan,
          aktif: masterBarang.aktif,
        })
        .from(masterBarang),
      db
        .select({
          kodeBarang: inboundLog.kodeBarang,
          total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)`,
        })
        .from(inboundLog)
        .where(and(INBOUND_ACCEPTED_SQL, lt(inboundLog.tanggal, from)))
        .groupBy(inboundLog.kodeBarang),
      db
        .select({
          kodeBarang: inboundLog.kodeBarang,
          total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)`,
        })
        .from(inboundLog)
        .where(and(INBOUND_ACCEPTED_SQL, gte(inboundLog.tanggal, from), lte(inboundLog.tanggal, to)))
        .groupBy(inboundLog.kodeBarang),
      db
        .select({
          kodeBarang: outboundLog.kodeBarang,
          total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)`,
        })
        .from(outboundLog)
        .where(and(OUTBOUND_DEDUCTED_SQL, lt(outboundLog.tanggalOrder, from)))
        .groupBy(outboundLog.kodeBarang),
      db
        .select({
          kodeBarang: outboundLog.kodeBarang,
          total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)`,
        })
        .from(outboundLog)
        .where(and(OUTBOUND_DEDUCTED_SQL, gte(outboundLog.tanggalOrder, from), lte(outboundLog.tanggalOrder, to)))
        .groupBy(outboundLog.kodeBarang),
      // KPI bulan berjalan (berdasarkan month terpilih)
      db
        .select({ id: inboundLog.id })
        .from(inboundLog)
        .where(and(INBOUND_ACCEPTED_SQL, gte(inboundLog.tanggal, monthStart), lte(inboundLog.tanggal, monthEnd))),
      db
        .select({ noDo: outboundLog.noDo })
        .from(outboundLog)
        .where(and(OUTBOUND_DEDUCTED_SQL, gte(outboundLog.tanggalOrder, monthStart), lte(outboundLog.tanggalOrder, monthEnd))),
      // Seluruh histori lot masuk s.d. akhir periode (replay FIFO per SKU).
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
        .where(and(INBOUND_ACCEPTED_SQL, lte(inboundLog.tanggal, to)))
        .orderBy(asc(inboundLog.tanggal), asc(inboundLog.id)),
      db
        .select({
          kodeBarang: outboundLog.kodeBarang,
          id: outboundLog.id,
          tanggal: outboundLog.tanggalOrder,
          qty: outboundLog.qty,
        })
        .from(outboundLog)
        .where(and(OUTBOUND_DEDUCTED_SQL, lte(outboundLog.tanggalOrder, to)))
        .orderBy(asc(outboundLog.tanggalOrder), asc(outboundLog.id)),
      // Notifikasi sidebar: seluruh PENDING_QC entity, tanpa filter bulan/status.
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(inboundLog)
        .where(eq(inboundLog.statusQc, 'PENDING_QC')),
      // Badge sidebar Outbound: No DO unik aktif, tanpa filter bulan/status.
      db
        .select({ total: sql<number>`count(distinct ${outboundLog.noDo})::int` })
        .from(outboundLog)
        .where(sql`${outboundLog.status} in ('DRAFT', 'PICKED', 'DISPATCHED')`),
      // Badge sidebar Stock Opname: seluruh opname OPEN, tanpa filter periode.
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(stockOpname)
        .where(sql`upper(trim(${stockOpname.statusRekonsiliasi})) in ('OPEN', 'PENDING')`),
      // Penyesuaian opname APPROVED s.d. akhir periode (formula sama dengan getCurrentSaldo outbound).
      db
        .select({ kodeBarang: stockOpname.kodeBarang, total: sql<string>`coalesce(sum(${stockOpname.selisih}), 0)` })
        .from(stockOpname)
        .where(and(sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'`, ...(to ? [lte(stockOpname.tanggalSo, to)] : [])))
        .groupBy(stockOpname.kodeBarang),
    ]);

    const inBeforeMap = new Map(inboundBefore.map((r) => [r.kodeBarang, toNum(r.total)]));
    const inRangeMap = new Map(inboundInRange.map((r) => [r.kodeBarang, toNum(r.total)]));
    const outBeforeMap = new Map(outboundBefore.map((r) => [r.kodeBarang, toNum(r.total)]));
    const outRangeMap = new Map(outboundInRange.map((r) => [r.kodeBarang, toNum(r.total)]));
    const opnameAdjMap = new Map(opnameAdjRows.map((r) => [r.kodeBarang, toNum(r.total)]));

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

    const stock = barangRows.map((row) => {
      const masterStokAwal = toNum(row.stokAwal);
      const minStok = toNum(row.minStok);
      const hppSatuan = toNum(row.hppSatuan);
      const inBefore = inBeforeMap.get(row.kodeBarang) || 0;
      const outBefore = outBeforeMap.get(row.kodeBarang) || 0;
      const stokMasuk = inRangeMap.get(row.kodeBarang) || 0;
      const stokKeluar = outRangeMap.get(row.kodeBarang) || 0;
      const penyesuaianOpname = opnameAdjMap.get(row.kodeBarang) || 0;
      // Stok awal periode = saldo kumulatif sebelum `from` (tanpa adjustment SO di jalur mutasi utama).
      const stokAwal = masterStokAwal + inBefore - outBefore;
      const sisa = stokAwal + stokMasuk - stokKeluar + penyesuaianOpname;
      const status = getStockStatus(sisa, minStok);
      const fifo = computeFifoLayers({
        stokAwal: masterStokAwal,
        fallbackHpp: hppSatuan,
        inboundLots: fifoInboundBySku.get(row.kodeBarang) || [],
        outboundEvents: fifoOutboundBySku.get(row.kodeBarang) || [],
      });
      return {
        kodeBarang: row.kodeBarang,
        namaBarang: row.namaBarang,
        kategori: row.kategori,
        satuan: row.satuan,
        stokAwal,
        stokMasuk,
        stokKeluar,
        penyesuaianOpname,
        sisa,
        saldo: sisa, // alias kompatibilitas
        minStok,
        hppSatuan,
        status,
        aktif: row.aktif,
        nilaiSisaFifo: fifo.totalNilaiSisaFifo,
        avgCostFifo: fifo.avgCostFifo,
      };
    });

    const activeStock = stock.filter((s) => s.aktif);
    const summary = {
      totalSkuAktif: activeStock.length,
      jumlahMinus: activeStock.filter((s) => s.status === 'MINUS').length,
      jumlahMenipis: activeStock.filter((s) => s.status === 'MENIPIS').length,
      jumlahHabis: activeStock.filter((s) => s.status === 'HABIS').length,
      totalDoBulanBerjalan: new Set(outboundMonthRows.map((r) => r.noDo)).size,
      totalInboundBulanBerjalan: inboundMonthRows.length,
      pendingQcCount: toNum(pendingQcRows[0]?.total),
      activeDoCount: toNum(activeDoRows[0]?.total),
      openOpnameCount: toNum(openOpnameRows[0]?.total),
      totalSisaStok: activeStock.reduce((acc, s) => acc + s.sisa, 0),
      totalNilaiSisaStok: activeStock.reduce((acc, s) => acc + s.sisa * s.hppSatuan, 0),
      totalNilaiSisaStokFifo: activeStock.reduce((acc, s) => acc + s.nilaiSisaFifo, 0),
      totalStokMasuk: activeStock.reduce((acc, s) => acc + s.stokMasuk, 0),
      totalNilaiStokMasuk: activeStock.reduce((acc, s) => acc + s.stokMasuk * s.hppSatuan, 0),
      totalPenyesuaianOpname: activeStock.reduce((acc, s) => acc + s.penyesuaianOpname, 0),
    };

    return NextResponse.json({
      ok: true,
      entity,
      period: { month, from, to },
      summary,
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
