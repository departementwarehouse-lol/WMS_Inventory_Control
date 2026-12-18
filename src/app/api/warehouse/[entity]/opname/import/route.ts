import { and, inArray, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { inboundLog, masterBarang, outboundLog, stockOpname } from '@/db/schema/warehouse';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso } from '@/lib/warehouse';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

const INBOUND_ACCEPTED_SQL = sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'RECEIVED', 'PUTAWAY COMPLETED')`;
const OUTBOUND_DEDUCTED_SQL = sql`upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED', 'DELIVERED')`;

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}
function isViewer(role: unknown): boolean {
  return String(role ?? '').trim().toUpperCase() === 'VIEWER';
}

export async function POST(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (isViewer(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat import opname.', 403);

    const body = await request.json().catch(() => null) as { rows?: Array<Record<string, unknown>> } | null;
    const rows = Array.isArray(body?.rows) ? body!.rows : null;
    if (!rows) return jsonError('Body JSON tidak valid. Harus berisi { rows: [...] }.');
    if (rows.length === 0) return jsonError('Tidak ada baris untuk diimport.');
    if (rows.length > 1000) return jsonError('Maksimal 1000 baris per import.');

    const codes = Array.from(new Set(rows.map((r) => String(r.kode_barang ?? '').trim()).filter(Boolean)));
    if (codes.length === 0) return jsonError('kode_barang wajib diisi.');

    const [mbRows, inAgg, outAgg, adjAgg] = await Promise.all([
      db.select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang, stokAwal: masterBarang.stokAwal }).from(masterBarang).where(inArray(masterBarang.kodeBarang, codes)),
      db.select({ kodeBarang: inboundLog.kodeBarang, total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` }).from(inboundLog).where(and(inArray(inboundLog.kodeBarang, codes), INBOUND_ACCEPTED_SQL)).groupBy(inboundLog.kodeBarang),
      db.select({ kodeBarang: outboundLog.kodeBarang, total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog).where(and(inArray(outboundLog.kodeBarang, codes), OUTBOUND_DEDUCTED_SQL)).groupBy(outboundLog.kodeBarang),
      db.select({ kodeBarang: stockOpname.kodeBarang, total: sql<string>`coalesce(sum(${stockOpname.selisih}), 0)` }).from(stockOpname).where(and(inArray(stockOpname.kodeBarang, codes), sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'`)).groupBy(stockOpname.kodeBarang),
    ]);

    const skuMap = new Map(mbRows.map((r) => [r.kodeBarang, { namaBarang: r.namaBarang, stokAwal: toNum(r.stokAwal) }]));
    const inMap = new Map(inAgg.map((r) => [r.kodeBarang, toNum(r.total)]));
    const outMap = new Map(outAgg.map((r) => [r.kodeBarang, toNum(r.total)]));
    const adjMap = new Map(adjAgg.map((r) => [r.kodeBarang, toNum(r.total)]));
    const saldoMap = new Map<string, number>();
    for (const [kode, info] of skuMap.entries()) {
      saldoMap.set(kode, info.stokAwal + (inMap.get(kode) || 0) - (outMap.get(kode) || 0) + (adjMap.get(kode) || 0));
    }

    const pic = session.namaLengkap || session.username;
    let success = 0;
    const errors: Array<{ row: number; kodeBarang?: string; error: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      const kodeBarang = String(r.kode_barang ?? '').trim();
      const stokFisik = normalizeNumber(r.stok_fisik, NaN);
      const info = skuMap.get(kodeBarang);
      if (!kodeBarang) { errors.push({ row: i + 2, error: 'kode_barang wajib diisi.' }); continue; }
      if (!info) { errors.push({ row: i + 2, kodeBarang, error: `SKU ${kodeBarang} tidak ditemukan.` }); continue; }
      if (!Number.isFinite(stokFisik)) { errors.push({ row: i + 2, kodeBarang, error: 'stok_fisik tidak valid.' }); continue; }

      const tanggalSo = normalizeDateToWitaIso(r.tanggal_so) || getTodayWitaIso();
      const periodeRaw = String(r.periode ?? '').trim();
      const periode = /^\d{4}-\d{2}$/.test(periodeRaw) ? periodeRaw : tanggalSo.slice(0, 7);
      const stokSistem = saldoMap.get(kodeBarang) ?? info.stokAwal;

      try {
        await db.insert(stockOpname).values({
          periode,
          tanggalSo,
          kodeBarang,
          namaBarang: info.namaBarang,
          stokSistem: String(stokSistem),
          stokFisik: String(stokFisik),
          selisih: String(stokFisik - stokSistem),
          statusRekonsiliasi: 'PENDING',
          alasanSelisih: String(r.catatan ?? '').trim() || null,
          pic,
        });
        success += 1;
      } catch (insertError) {
        errors.push({ row: i + 2, kodeBarang, error: insertError instanceof Error ? insertError.message : 'Gagal menyimpan baris.' });
      }
    }

    return NextResponse.json({ ok: true, entity, summary: { success, failed: errors.length }, errors });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal import opname.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
