import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { inboundLog, masterBarang, outboundLog, stockOpname, stockProjection } from '@/db/schema/warehouse';
import { getTodayWitaIso } from '@/lib/warehouse';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';
import { getActiveStockPositions } from '@/lib/stock-position';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function round3(n: number): number {
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

const INBOUND_ACCEPTED_SQL = sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'RECEIVED', 'PUTAWAY COMPLETED')`;
const OUTBOUND_DEDUCTED_SQL = sql`upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED', 'DELIVERED')`;

const BULAN = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function hitungAkurasi(absSelisih: number, stokSistem: number): number | null {
  if (!(stokSistem > 0)) return null;
  const akurasi = (1 - absSelisih / stokSistem) * 100;
  return round2(clamp(akurasi, 0, 100));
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
    const yearRaw = (url.searchParams.get('year') || '').trim();
    const defaultYear = Number(getTodayWitaIso().slice(0, 4));
    let year = defaultYear;
    if (yearRaw) {
      if (!/^\d{4}$/.test(yearRaw)) return jsonError('Parameter year tidak valid. Gunakan format YYYY.');
      year = Number(yearRaw);
      if (!Number.isFinite(year) || year < 2000 || year > 2100) {
        return jsonError('Parameter year di luar rentang yang didukung (2000-2100).');
      }
    }

    const start = `${year}-01-01`;
    const end = `${year}-12-31`;

    const [inboundRows, outboundMonthlyRows, opnameMonthlyRows, projectionRows, positions] = await Promise.all([
      // Inbound pembelian: qty lolos QC * (harga_satuan > 0 ? harga_satuan : HPP master barang).
      db
        .select({
          totalQty: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)`,
          totalNilai: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc} * (case when ${inboundLog.hargaSatuan} > 0 then ${inboundLog.hargaSatuan} else coalesce(${masterBarang.hppSatuan}, 0) end)), 0)`,
        })
        .from(inboundLog)
        .leftJoin(masterBarang, eq(masterBarang.kodeBarang, inboundLog.kodeBarang))
        .where(and(
          gte(inboundLog.tanggal, start),
          lte(inboundLog.tanggal, end),
          INBOUND_ACCEPTED_SQL
        )),
      // Outbound pengeluaran bulanan: qty * HPP master barang.
      db
        .select({
          periode: sql<string>`substring(${outboundLog.tanggalOrder} from 1 for 7)`,
          qty: sql<string>`coalesce(sum(${outboundLog.qty}), 0)`,
          nilai: sql<string>`coalesce(sum(${outboundLog.qty} * coalesce(${masterBarang.hppSatuan}, 0)), 0)`,
        })
        .from(outboundLog)
        .leftJoin(masterBarang, eq(masterBarang.kodeBarang, outboundLog.kodeBarang))
        .where(and(
          gte(outboundLog.tanggalOrder, start),
          lte(outboundLog.tanggalOrder, end),
          OUTBOUND_DEDUCTED_SQL
        ))
        .groupBy(sql`substring(${outboundLog.tanggalOrder} from 1 for 7)`),
      // Stock opname approved bulanan untuk akurasi: |selisih| dibanding stok sistem.
      db
        .select({
          periode: sql<string>`substring(${stockOpname.tanggalSo} from 1 for 7)`,
          absSelisih: sql<string>`coalesce(sum(abs(${stockOpname.selisih})), 0)`,
          stokSistem: sql<string>`coalesce(sum(${stockOpname.stokSistem}), 0)`,
        })
        .from(stockOpname)
        .where(and(
          gte(stockOpname.tanggalSo, start),
          lte(stockOpname.tanggalSo, end),
          sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'`
        ))
        .groupBy(sql`substring(${stockOpname.tanggalSo} from 1 for 7)`),
      // Total proyeksi stock untuk tahun terpilih (semua produk).
      db
        .select({
          totalQtyProyeksi: sql<string>`coalesce(sum(${stockProjection.qtyProyeksi}), 0)`,
        })
        .from(stockProjection)
        .where(and(
          gte(stockProjection.periode, `${year}-01`),
          lte(stockProjection.periode, `${year}-12`)
        )),
      getActiveStockPositions(db),
    ]);

    const inboundAgg = inboundRows[0];
    const inboundPembelian = {
      totalQty: round3(toNum(inboundAgg?.totalQty)),
      totalNilai: round2(toNum(inboundAgg?.totalNilai)),
    };

    const outboundMap = new Map<string, { qty: number; nilai: number }>();
    for (const r of outboundMonthlyRows as any[]) {
      const key = String(r.periode || '');
      outboundMap.set(key, { qty: toNum(r.qty), nilai: toNum(r.nilai) });
    }

    const opnameMap = new Map<string, { absSelisih: number; stokSistem: number }>();
    for (const r of opnameMonthlyRows as any[]) {
      const key = String(r.periode || '');
      opnameMap.set(key, { absSelisih: toNum(r.absSelisih), stokSistem: toNum(r.stokSistem) });
    }

    let totalOutboundQty = 0;
    let totalOutboundNilai = 0;
    let totalAbsSelisih = 0;
    let totalStokSistem = 0;

    const outboundBulanan = [];
    const stockOpnameBulanan = [];

    for (let i = 0; i < 12; i++) {
      const mm = String(i + 1).padStart(2, '0');
      const periode = `${year}-${mm}`;
      const out = outboundMap.get(periode) ?? { qty: 0, nilai: 0 };
      totalOutboundQty += out.qty;
      totalOutboundNilai += out.nilai;
      outboundBulanan.push({
        bulan: BULAN[i],
        bulanKe: i + 1,
        periode,
        qty: round3(out.qty),
        nilai: round2(out.nilai),
      });

      const op = opnameMap.get(periode) ?? { absSelisih: 0, stokSistem: 0 };
      totalAbsSelisih += op.absSelisih;
      totalStokSistem += op.stokSistem;
      stockOpnameBulanan.push({
        bulan: BULAN[i],
        bulanKe: i + 1,
        periode,
        akurasi: hitungAkurasi(op.absSelisih, op.stokSistem),
      });
    }

    const stockOpnameAccuracy = hitungAkurasi(totalAbsSelisih, totalStokSistem);

    const totalSisaStok = round3(positions.reduce((acc, p) => acc + p.sisa, 0));
    const totalQtyProyeksi = round3(toNum((projectionRows[0] as any)?.totalQtyProyeksi));
    const stockAvailableActualPercent = totalQtyProyeksi > 0
      ? round2((totalSisaStok / totalQtyProyeksi) * 100)
      : null;
    const stockAvailablePercent = stockAvailableActualPercent === null
      ? null
      : round2(clamp(stockAvailableActualPercent, 0, 100));

    return NextResponse.json({
      ok: true,
      entity,
      year,
      inboundPembelian,
      outboundPengeluaran: {
        totalQty: round3(totalOutboundQty),
        totalNilai: round2(totalOutboundNilai),
      },
      outboundBulanan,
      stockOpnameAccuracy,
      stockOpnameBulanan,
      stockAvailable: {
        totalSisaStok,
        totalQtyProyeksi,
        persen: stockAvailablePercent,
        persenAktual: stockAvailableActualPercent,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[dashboard-analytics] GET failed:', error);
    return NextResponse.json(
      {
        ok: false,
        error: 'Gagal memuat analitik dashboard gudang.',
        detail: process.env.NODE_ENV === 'production' ? undefined : message,
      },
      { status: 500 }
    );
  }
}
