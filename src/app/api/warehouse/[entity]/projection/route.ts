import { asc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { masterBarang, stockProjection } from '@/db/schema/warehouse';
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
    const periodeRaw = (url.searchParams.get('periode') || '').trim();
    const periode = periodeRaw || getTodayWitaIso().slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periode)) {
      return jsonError('Parameter periode tidak valid. Gunakan format YYYY-MM.');
    }

    const [rowsRaw, positions] = await Promise.all([
      db
        .select({
          id: stockProjection.id,
          periode: stockProjection.periode,
          kodeBarang: stockProjection.kodeBarang,
          namaBarang: masterBarang.namaBarang,
          satuan: masterBarang.satuan,
          qtyProyeksi: stockProjection.qtyProyeksi,
          catatan: stockProjection.catatan,
          updatedBy: stockProjection.updatedBy,
          updatedAt: stockProjection.updatedAt,
        })
        .from(stockProjection)
        .leftJoin(masterBarang, eq(masterBarang.kodeBarang, stockProjection.kodeBarang))
        .where(eq(stockProjection.periode, periode))
        .orderBy(asc(stockProjection.kodeBarang)),
      getActiveStockPositions(db),
    ]);

    const sisaMap = new Map<string, number>(positions.map((p) => [p.kodeBarang, p.sisa]));
    const rows = rowsRaw.map((r: any) => {
      const qtyProyeksi = round3(toNum(r.qtyProyeksi));
      const sisaStok = round3(sisaMap.get(String(r.kodeBarang)) ?? 0);
      return {
        id: r.id,
        periode: r.periode,
        kodeBarang: r.kodeBarang,
        namaBarang: r.namaBarang ?? null,
        satuan: r.satuan ?? null,
        qtyProyeksi,
        sisaStok,
        coveragePercent: qtyProyeksi > 0 ? round2(clamp((sisaStok / qtyProyeksi) * 100, 0, 100)) : null,
        catatan: r.catatan ?? null,
        updatedBy: r.updatedBy ?? null,
        updatedAt: r.updatedAt ? new Date(r.updatedAt).toISOString() : null,
      };
    });

    const totalSisaStok = round3(positions.reduce((acc, p) => acc + p.sisa, 0));
    const totalQtyProyeksi = round3(rows.reduce((acc, r) => acc + r.qtyProyeksi, 0));
    const actualPercent = totalQtyProyeksi > 0 ? round2((totalSisaStok / totalQtyProyeksi) * 100) : null;

    return NextResponse.json({
      ok: true,
      entity,
      periode,
      totalSisaStok,
      totalQtyProyeksi,
      stockAvailablePercent: actualPercent === null ? null : clamp(actualPercent, 0, 100),
      stockAvailableActualPercent: actualPercent,
      rows,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[projection] GET failed:', error);
    return NextResponse.json(
      {
        ok: false,
        error: 'Gagal memuat proyeksi stock.',
        detail: process.env.NODE_ENV === 'production' ? undefined : message,
      },
      { status: 500 }
    );
  }
}
