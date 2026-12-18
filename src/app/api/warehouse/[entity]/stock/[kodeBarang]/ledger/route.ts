import { and, asc, eq, gte, lt, lte, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { inboundLog, masterBarang, outboundLog, stockOpname } from '@/db/schema/warehouse';
import { computeFifoLayers } from '@/lib/fifo';
import { WITA_TIME_ZONE } from '@/lib/normalize';
import { getStockStatus, monthRange, normalizeDateRange } from '@/lib/warehouse';
import { requireWarehouseContext } from '@/lib/warehouse-api';

function getWitaYearMonth(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: WITA_TIME_ZONE, year: 'numeric', month: '2-digit' }).formatToParts(now);
  const y = parts.find((p) => p.type === 'year')?.value ?? String(now.getUTCFullYear());
  const m = parts.find((p) => p.type === 'month')?.value ?? String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}
function toNum(v: unknown): number { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? n : 0; }

const INBOUND_ACCEPTED_SQL = sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'RECEIVED', 'PUTAWAY COMPLETED')`;
const OUTBOUND_DEDUCTED_SQL = sql`upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED', 'DELIVERED')`;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ entity: string; kodeBarang: string }> }
) {
  try {
    const { entity: entityParam, kodeBarang: kodeBarangParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity } = ctx;

    const kodeBarang = decodeURIComponent(String(kodeBarangParam || '')).trim();
    if (!kodeBarang) return NextResponse.json({ ok: false, error: 'kodeBarang wajib diisi.' }, { status: 400 });

    const url = new URL(request.url);
    const fallbackMonth = getWitaYearMonth();
    const range = normalizeDateRange({ month: url.searchParams.get('month'), from: url.searchParams.get('from'), to: url.searchParams.get('to') }, fallbackMonth);
    if (!range) return NextResponse.json({ ok: false, error: 'Parameter tanggal tidak valid.' }, { status: 400 });
    const { month, from, to } = range;

    const [skuRows, inBeforeRows, outBeforeRows, inboundRows, outboundRows, fifoInboundRows, fifoOutboundRows, opnameRows] = await Promise.all([
      db.select({
        kodeBarang: masterBarang.kodeBarang,
        namaBarang: masterBarang.namaBarang,
        kategori: masterBarang.kategori,
        satuan: masterBarang.satuan,
        stokAwal: masterBarang.stokAwal,
        minStok: masterBarang.minStok,
        hppSatuan: masterBarang.hppSatuan,
        aktif: masterBarang.aktif,
      }).from(masterBarang).where(eq(masterBarang.kodeBarang, kodeBarang)).limit(1),
      db.select({ total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` }).from(inboundLog)
        .where(and(eq(inboundLog.kodeBarang, kodeBarang), INBOUND_ACCEPTED_SQL, lt(inboundLog.tanggal, from))),
      db.select({ total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog)
        .where(and(eq(outboundLog.kodeBarang, kodeBarang), OUTBOUND_DEDUCTED_SQL, lt(outboundLog.tanggalOrder, from))),
      db.select({
        id: inboundLog.id,
        tanggal: inboundLog.tanggal,
        noDokumen: inboundLog.noDokumen,
        supplier: inboundLog.supplier,
        qty: inboundLog.qtyLolosQc,
        status: inboundLog.statusQc,
        pic: inboundLog.pic,
        catatan: inboundLog.catatan,
      }).from(inboundLog)
        .where(and(eq(inboundLog.kodeBarang, kodeBarang), INBOUND_ACCEPTED_SQL, gte(inboundLog.tanggal, from), lte(inboundLog.tanggal, to)))
        .orderBy(asc(inboundLog.tanggal), asc(inboundLog.id)),
      db.select({
        id: outboundLog.id,
        tanggal: outboundLog.tanggalOrder,
        noDo: outboundLog.noDo,
        namaOutlet: outboundLog.namaOutlet,
        kodeOutlet: outboundLog.kodeOutlet,
        qty: outboundLog.qty,
        status: outboundLog.status,
        pic: outboundLog.pic,
        catatan: outboundLog.catatan,
      }).from(outboundLog)
        .where(and(eq(outboundLog.kodeBarang, kodeBarang), OUTBOUND_DEDUCTED_SQL, gte(outboundLog.tanggalOrder, from), lte(outboundLog.tanggalOrder, to)))
        .orderBy(asc(outboundLog.tanggalOrder), asc(outboundLog.id)),
      // Seluruh histori lot masuk s.d. akhir periode (untuk replay FIFO).
      db.select({
        id: inboundLog.id,
        tanggal: inboundLog.tanggal,
        noDokumen: inboundLog.noDokumen,
        qtyLolosQc: inboundLog.qtyLolosQc,
        hargaSatuan: inboundLog.hargaSatuan,
      }).from(inboundLog)
        .where(and(eq(inboundLog.kodeBarang, kodeBarang), INBOUND_ACCEPTED_SQL, lte(inboundLog.tanggal, to)))
        .orderBy(asc(inboundLog.tanggal), asc(inboundLog.id)),
      db.select({
        id: outboundLog.id,
        tanggal: outboundLog.tanggalOrder,
        qty: outboundLog.qty,
      }).from(outboundLog)
        .where(and(eq(outboundLog.kodeBarang, kodeBarang), OUTBOUND_DEDUCTED_SQL, lte(outboundLog.tanggalOrder, to)))
        .orderBy(asc(outboundLog.tanggalOrder), asc(outboundLog.id)),
      // Penyesuaian stock opname APPROVED s.d. akhir periode (sinkron getCurrentSaldo outbound).
      db.select({
        id: stockOpname.id,
        tanggal: stockOpname.tanggalSo,
        selisih: stockOpname.selisih,
        alasanSelisih: stockOpname.alasanSelisih,
        pic: stockOpname.pic,
      }).from(stockOpname)
        .where(and(eq(stockOpname.kodeBarang, kodeBarang), sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'`, lte(stockOpname.tanggalSo, to)))
        .orderBy(asc(stockOpname.tanggalSo), asc(stockOpname.id)),
    ]);

    const sku = skuRows[0];
    if (!sku) return NextResponse.json({ ok: false, error: `SKU ${kodeBarang} tidak ditemukan.` }, { status: 404 });

    const masterStokAwal = toNum(sku.stokAwal);
    const inBefore = toNum(inBeforeRows[0]?.total);
    const outBefore = toNum(outBeforeRows[0]?.total);
    const opnameBefore = opnameRows.filter((r) => r.tanggal < from).reduce((acc, r) => acc + toNum(r.selisih), 0);
    const openingBalance = masterStokAwal + inBefore - outBefore + opnameBefore;

    // Replay FIFO seluruh histori s.d. akhir periode.
    const fifo = computeFifoLayers({
      stokAwal: masterStokAwal,
      fallbackHpp: toNum(sku.hppSatuan),
      inboundLots: fifoInboundRows.map((r) => ({
        id: r.id,
        tanggal: r.tanggal,
        noDokumen: r.noDokumen,
        qtyLolosQc: toNum(r.qtyLolosQc),
        hargaSatuan: toNum(r.hargaSatuan),
      })),
      outboundEvents: fifoOutboundRows.map((r) => ({
        id: r.id,
        tanggal: r.tanggal,
        qty: toNum(r.qty),
      })),
    });

    type LedgerRow = {
      id: string;
      tanggal: string;
      noDokumen: string;
      jenis: 'INBOUND' | 'OUTBOUND' | 'PENYESUAIAN';
      keterangan: string;
      qtyMasuk: number;
      qtyKeluar: number;
      saldoBerjalan: number;
      status: string;
      pic: string | null;
      nilaiFifo?: number;
    };

    const events: Array<Omit<LedgerRow, 'saldoBerjalan'> & { sortKey: string }> = [];
    for (const r of inboundRows) {
      events.push({
        id: `IN-${r.id}`,
        tanggal: r.tanggal,
        noDokumen: r.noDokumen,
        jenis: 'INBOUND',
        keterangan: r.supplier ? `Supplier: ${r.supplier}` : (r.catatan || '-'),
        qtyMasuk: toNum(r.qty),
        qtyKeluar: 0,
        status: String(r.status || ''),
        pic: r.pic ?? null,
        sortKey: `${r.tanggal}|1|${String(r.id).padStart(10, '0')}`,
      });
    }
    for (const r of outboundRows) {
      const outlet = r.namaOutlet || r.kodeOutlet || '-';
      events.push({
        id: `OUT-${r.id}`,
        tanggal: r.tanggal,
        noDokumen: r.noDo,
        jenis: 'OUTBOUND',
        keterangan: `Outlet: ${outlet}`,
        qtyMasuk: 0,
        qtyKeluar: toNum(r.qty),
        status: String(r.status || ''),
        pic: r.pic ?? null,
        nilaiFifo: fifo.outboundValues[String(r.id)]?.nilaiFifo,
        sortKey: `${r.tanggal}|2|${String(r.id).padStart(10, '0')}`,
      });
    }
    for (const r of opnameRows) {
      if (r.tanggal < from || r.tanggal > to) continue;
      const selisih = toNum(r.selisih);
      if (selisih === 0) continue;
      events.push({
        id: `ADJ-${r.id}`,
        tanggal: r.tanggal,
        noDokumen: `Opname #${r.id}`,
        jenis: 'PENYESUAIAN',
        keterangan: r.alasanSelisih || 'Penyesuaian stock opname (APPROVED)',
        qtyMasuk: selisih > 0 ? selisih : 0,
        qtyKeluar: selisih < 0 ? -selisih : 0,
        status: 'APPROVED',
        pic: r.pic ?? null,
        sortKey: `${r.tanggal}|1.5|${String(r.id).padStart(10, '0')}`,
      });
    }
    events.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

    let running = openingBalance;
    let totalMasuk = 0;
    let totalKeluar = 0;
    const rows: LedgerRow[] = events.map((e) => {
      running = running + e.qtyMasuk - e.qtyKeluar;
      totalMasuk += e.qtyMasuk;
      totalKeluar += e.qtyKeluar;
      const { sortKey, ...rest } = e;
      return { ...rest, saldoBerjalan: running };
    });

    const sisa = openingBalance + totalMasuk - totalKeluar;

    return NextResponse.json({
      ok: true,
      entity,
      period: { month, from, to },
      sku: {
        kodeBarang: sku.kodeBarang,
        namaBarang: sku.namaBarang,
        kategori: sku.kategori,
        satuan: sku.satuan,
        minStok: toNum(sku.minStok),
        aktif: sku.aktif,
      },
      openingBalance,
      totalMasuk,
      totalKeluar,
      penyesuaianOpname: opnameRows.reduce((acc, r) => acc + toNum(r.selisih), 0),
      sisa,
      status: getStockStatus(sisa, toNum(sku.minStok)),
      fifo: {
        remainingLayers: fifo.remainingLayers,
        totalNilaiSisaFifo: fifo.totalNilaiSisaFifo,
        avgCostFifo: fifo.avgCostFifo,
        fallbackHppUsed: fifo.fallbackHppUsed,
      },
      rows,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal memuat kartu stok.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
