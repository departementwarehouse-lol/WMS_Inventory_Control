import { and, gte, lte, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { outboundLog, pengajuanOrder } from '@/db/schema/warehouse';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';
import { OUTBOUND_DEDUCTED_SQL } from '@/lib/stock-balance';
import { getActiveStockPositions } from '@/lib/stock-position';
import { getTodayWitaIso, parseIsoDateToUtcMs } from '@/lib/warehouse';

const DEFAULT_LEAD_TIME_HARI = 14;
const DEMAND_WINDOW_DAYS = 30;
const TARGET_COVER_DAYS = 30;
const SAFETY_FALLBACK_DAYS = 7;

type Rekomendasi = 'ORDER NOW' | 'MONITOR' | 'AMAN';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function round3(n: number): number {
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const ms = parseIsoDateToUtcMs(iso);
  if (ms === null) return iso;
  return new Date(ms + deltaDays * 86_400_000).toISOString().slice(0, 10);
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
    const leadRaw = (url.searchParams.get('leadTime') ?? url.searchParams.get('leadTimeHari') ?? '').trim();

    let leadTimeHari = DEFAULT_LEAD_TIME_HARI;
    let leadTimeSource: 'query' | 'pengajuan_order' | 'default' = 'default';

    if (leadRaw) {
      const n = Number(leadRaw);
      if (!Number.isFinite(n) || n <= 0) {
        return jsonError('Parameter leadTime harus berupa angka lebih dari 0.');
      }
      leadTimeHari = Math.min(365, Math.max(1, Math.round(n)));
      leadTimeSource = 'query';
    } else {
      const avgRows = await db
        .select({
          avgHari: sql<string>`coalesce(avg(${pengajuanOrder.lamaPengerjaanHari}), 0)`,
        })
        .from(pengajuanOrder)
        .where(
          sql`${pengajuanOrder.lamaPengerjaanHari} is not null and ${pengajuanOrder.lamaPengerjaanHari} > 0`
        );
      const avg = toNum(avgRows[0]?.avgHari);
      if (avg > 0) {
        leadTimeHari = Math.min(365, Math.max(1, Math.round(avg)));
        leadTimeSource = 'pengajuan_order';
      }
    }

    const today = getTodayWitaIso();
    const from30 = shiftIsoDate(today, -(DEMAND_WINDOW_DAYS - 1));

    const [positions, demandRows] = await Promise.all([
      getActiveStockPositions(db, today),
      db
        .select({
          kodeBarang: outboundLog.kodeBarang,
          total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)`,
        })
        .from(outboundLog)
        .where(
          and(
            OUTBOUND_DEDUCTED_SQL,
            gte(outboundLog.tanggalOrder, from30),
            lte(outboundLog.tanggalOrder, today)
          )
        )
        .groupBy(outboundLog.kodeBarang),
    ]);

    const demandMap = new Map<string, number>(
      demandRows.map((r: any) => [String(r.kodeBarang), toNum(r.total)])
    );

    const rows = positions.map((p) => {
        const totalOut30 = demandMap.get(p.kodeBarang) ?? 0;
        const avgDailyDemand = totalOut30 / DEMAND_WINDOW_DAYS;
        const minStok = toNum(p.minStok);
        const safetyStock = minStok > 0 ? minStok : Math.ceil(avgDailyDemand * SAFETY_FALLBACK_DAYS);
        const rop = Math.ceil(avgDailyDemand * leadTimeHari + safetyStock);
        const roq = Math.max(0, Math.ceil(avgDailyDemand * TARGET_COVER_DAYS + safetyStock - p.sisa));
        const sisaStok = round3(p.sisa);

        let rekomendasi: Rekomendasi = 'AMAN';
        if (sisaStok <= rop) rekomendasi = 'ORDER NOW';
        else if (sisaStok <= Math.ceil(rop * 1.2)) rekomendasi = 'MONITOR';

        return {
          kodeBarang: p.kodeBarang,
          namaBarang: p.namaBarang,
          kategori: p.kategori,
          satuan: p.satuan,
          sisaStok,
          minStok,
          totalOut30: round3(totalOut30),
          avgDailyDemand: round3(avgDailyDemand),
          leadTimeHari,
          safetyStock,
          rop,
          roq,
          rekomendasi,
        };
      });

    const priority: Record<Rekomendasi, number> = { 'ORDER NOW': 0, MONITOR: 1, AMAN: 2 };
    rows.sort((a, b) => {
      const diff = priority[a.rekomendasi] - priority[b.rekomendasi];
      if (diff !== 0) return diff;
      if (b.roq !== a.roq) return b.roq - a.roq;
      return a.kodeBarang.localeCompare(b.kodeBarang);
    });

    const summary = {
      totalSku: rows.length,
      orderNow: rows.filter((r) => r.rekomendasi === 'ORDER NOW').length,
      monitor: rows.filter((r) => r.rekomendasi === 'MONITOR').length,
      aman: rows.filter((r) => r.rekomendasi === 'AMAN').length,
    };

    return NextResponse.json({
      ok: true,
      entity,
      generatedAt: new Date().toISOString(),
      asOfDate: today,
      demandWindow: { from: from30, to: today, days: DEMAND_WINDOW_DAYS },
      leadTimeHari,
      leadTimeSource,
      summary,
      rows,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[planning] GET failed:', error);
    return NextResponse.json(
      {
        ok: false,
        error: 'Gagal memuat perencanaan ROP/ROQ.',
        detail: process.env.NODE_ENV === 'production' ? undefined : message,
      },
      { status: 500 }
    );
  }
}
