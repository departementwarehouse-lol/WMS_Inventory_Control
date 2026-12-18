import { inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { inboundLog, masterBarang } from '@/db/schema/warehouse';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso } from '@/lib/warehouse';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function isViewer(role: unknown): boolean {
  return String(role ?? '').trim().toUpperCase() === 'VIEWER';
}

export async function POST(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (isViewer(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat import inbound.', 403);

    const body = await request.json().catch(() => null) as { rows?: Array<Record<string, unknown>> } | null;
    const rows = Array.isArray(body?.rows) ? body!.rows : null;
    if (!rows) return jsonError('Body JSON tidak valid. Harus berisi { rows: [...] }.');
    if (rows.length === 0) return jsonError('Tidak ada baris untuk diimport.');
    if (rows.length > 1000) return jsonError('Maksimal 1000 baris per import.');

    const codes = Array.from(new Set(rows.map((r) => String(r.kode_barang ?? '').trim()).filter(Boolean)));
    if (codes.length === 0) return jsonError('kode_barang wajib diisi.');

    const skuRows = await db.select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang }).from(masterBarang).where(inArray(masterBarang.kodeBarang, codes));
    const skuMap = new Map(skuRows.map((r) => [r.kodeBarang, r.namaBarang]));
    const pic = session.namaLengkap || session.username;

    let success = 0;
    const errors: Array<{ row: number; kodeBarang?: string; error: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      const kodeBarang = String(r.kode_barang ?? '').trim();
      const qty = normalizeNumber(r.qty_terima, NaN);
      if (!kodeBarang) { errors.push({ row: i + 2, error: 'kode_barang wajib diisi.' }); continue; }
      if (!skuMap.has(kodeBarang)) { errors.push({ row: i + 2, kodeBarang, error: `SKU ${kodeBarang} tidak ditemukan.` }); continue; }
      if (!Number.isFinite(qty) || qty <= 0) { errors.push({ row: i + 2, kodeBarang, error: 'qty_terima harus lebih dari 0.' }); continue; }

      const tanggal = normalizeDateToWitaIso(r.tanggal_terima) || getTodayWitaIso();
      const noDokumen = String(r.no_po ?? '').trim() || `IMPORT-${tanggal}`;
      try {
        await db.insert(inboundLog).values({
          noDokumen,
          tanggal,
          supplier: String(r.supplier ?? '').trim() || null,
          kodeBarang,
          namaBarang: skuMap.get(kodeBarang) || null,
          qtyDiterima: String(qty),
          qtyLolosQc: '0',
          qtyReject: '0',
          statusQc: 'PENDING_QC',
          pic,
          catatan: String(r.catatan ?? '').trim() || null,
          qtyTarget: String(qty),
        });
        success += 1;
      } catch (insertError) {
        errors.push({ row: i + 2, kodeBarang, error: insertError instanceof Error ? insertError.message : 'Gagal menyimpan baris.' });
      }
    }

    return NextResponse.json({ ok: true, entity, summary: { success, failed: errors.length }, errors });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal import inbound.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
