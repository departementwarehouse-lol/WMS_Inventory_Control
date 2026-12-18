import { and, eq, lte, sql } from 'drizzle-orm';

import { inboundLog, masterBarang, outboundLog, stockOpname } from '@/db/schema/warehouse';

export const INBOUND_ACCEPTED_SQL = sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'RECEIVED', 'PUTAWAY COMPLETED')`;
export const OUTBOUND_DEDUCTED_SQL = sql`upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED', 'DELIVERED')`;

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Saldo sistem 1 SKU pada tanggal tertentu:
 * stok_awal + inbound diterima - outbound deducted + penyesuaian opname APPROVED.
 * Formula sama dengan validasi stok outbound.
 */
export async function computeStokSistemAt(db: any, kodeBarang: string, dateIso: string): Promise<number> {
  const [mbRows, inAgg, outAgg, adjAgg] = await Promise.all([
    db.select({ stokAwal: masterBarang.stokAwal }).from(masterBarang).where(eq(masterBarang.kodeBarang, kodeBarang)).limit(1),
    db.select({ total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` }).from(inboundLog)
      .where(and(eq(inboundLog.kodeBarang, kodeBarang), INBOUND_ACCEPTED_SQL, lte(inboundLog.tanggal, dateIso))),
    db.select({ total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog)
      .where(and(eq(outboundLog.kodeBarang, kodeBarang), OUTBOUND_DEDUCTED_SQL, lte(outboundLog.tanggalOrder, dateIso))),
    db.select({ total: sql<string>`coalesce(sum(${stockOpname.selisih}), 0)` }).from(stockOpname)
      .where(and(eq(stockOpname.kodeBarang, kodeBarang), sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'`, lte(stockOpname.tanggalSo, dateIso))),
  ]);
  return toNum(mbRows[0]?.stokAwal) + toNum(inAgg[0]?.total) - toNum(outAgg[0]?.total) + toNum(adjAgg[0]?.total);
}
