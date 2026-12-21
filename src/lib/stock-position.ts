import { and, eq, lte, sql } from 'drizzle-orm';

import { inboundLog, masterBarang, outboundLog, stockOpname } from '@/db/schema/warehouse';
import { getTodayWitaIso } from '@/lib/warehouse';
import { INBOUND_ACCEPTED_SQL, OUTBOUND_DEDUCTED_SQL } from '@/lib/stock-balance';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

export type ActiveStockPosition = {
  kodeBarang: string;
  namaBarang: string;
  kategori: string | null;
  satuan: string;
  stokAwal: number;
  minStok: number;
  hppSatuan: number;
  aktif: boolean;
  sisa: number;
};

/**
 * Posisi stok terkini seluruh SKU aktif s.d. tanggal `asOfIso` (default hari ini WITA).
 * Formula sama dengan summary: stok_awal + inbound diterima - outbound deducted + penyesuaian opname APPROVED.
 */
export async function getActiveStockPositions(db: any, asOfIso?: string): Promise<ActiveStockPosition[]> {
  const cutoff = asOfIso || getTodayWitaIso();
  const [masters, inboundRows, outboundRows, opnameRows] = await Promise.all([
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
      .from(masterBarang)
      .where(eq(masterBarang.aktif, true)),
    db
      .select({
        kodeBarang: inboundLog.kodeBarang,
        total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)`,
      })
      .from(inboundLog)
      .where(and(INBOUND_ACCEPTED_SQL, lte(inboundLog.tanggal, cutoff)))
      .groupBy(inboundLog.kodeBarang),
    db
      .select({
        kodeBarang: outboundLog.kodeBarang,
        total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)`,
      })
      .from(outboundLog)
      .where(and(OUTBOUND_DEDUCTED_SQL, lte(outboundLog.tanggalOrder, cutoff)))
      .groupBy(outboundLog.kodeBarang),
    db
      .select({
        kodeBarang: stockOpname.kodeBarang,
        total: sql<string>`coalesce(sum(${stockOpname.selisih}), 0)`,
      })
      .from(stockOpname)
      .where(
        and(
          sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'`,
          lte(stockOpname.tanggalSo, cutoff)
        )
      )
      .groupBy(stockOpname.kodeBarang),
  ]);

  const inMap = new Map<string, number>(inboundRows.map((r: any) => [String(r.kodeBarang), toNum(r.total)]));
  const outMap = new Map<string, number>(outboundRows.map((r: any) => [String(r.kodeBarang), toNum(r.total)]));
  const adjMap = new Map<string, number>(opnameRows.map((r: any) => [String(r.kodeBarang), toNum(r.total)]));

  return masters.map((m: any) => {
    const kodeBarang = String(m.kodeBarang);
    const stokAwal = toNum(m.stokAwal);
    const sisa = stokAwal + (inMap.get(kodeBarang) ?? 0) - (outMap.get(kodeBarang) ?? 0) + (adjMap.get(kodeBarang) ?? 0);
    return {
      kodeBarang,
      namaBarang: String(m.namaBarang ?? ''),
      kategori: (m.kategori ?? null) as string | null,
      satuan: String(m.satuan ?? 'PCS'),
      stokAwal,
      minStok: toNum(m.minStok),
      hppSatuan: toNum(m.hppSatuan),
      aktif: true,
      sisa,
    };
  });
}
