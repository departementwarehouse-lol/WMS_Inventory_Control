import { inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbMaster } from '@/db';
import { leadTimeOutlet, masterOutlet } from '@/db/schema/master';
import { masterBarang, outboundLog } from '@/db/schema/warehouse';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso } from '@/lib/warehouse';
import { requireWarehouseContext } from '@/lib/warehouse-api';

function isViewer(role: unknown): boolean {
  return String(role ?? '').trim().toUpperCase() === 'VIEWER';
}

export async function POST(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (isViewer(session.role)) return NextResponse.json({ ok: false, error: 'Akses ditolak. VIEWER tidak dapat import outbound.' }, { status: 403 });

    const body = await request.json().catch(() => null) as { rows?: Array<Record<string, unknown>> } | null;
    const rows = Array.isArray(body?.rows) ? body!.rows : null;
    if (!rows) return NextResponse.json({ ok: false, error: 'Body JSON tidak valid. Harus berisi { rows: [...] }.' }, { status: 400 });
    if (rows.length === 0) return NextResponse.json({ ok: false, error: 'Tidak ada baris untuk diimport.' }, { status: 400 });
    if (rows.length > 1000) return NextResponse.json({ ok: false, error: 'Maksimal 1000 baris per import.' }, { status: 400 });

    const codes = Array.from(new Set(rows.map((r) => String(r.kode_barang ?? '').trim()).filter(Boolean)));
    const outletCodes = Array.from(new Set(rows.map((r) => String(r.outlet ?? '').trim()).filter(Boolean)));
    const [skuRows, outletRows, leadRows] = await Promise.all([
      codes.length ? db.select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang }).from(masterBarang).where(inArray(masterBarang.kodeBarang, codes)) : [],
      outletCodes.length ? dbMaster.select({ kodeOutlet: masterOutlet.kodeOutlet, namaOutlet: masterOutlet.namaOutlet }).from(masterOutlet).where(inArray(masterOutlet.kodeOutlet, outletCodes)) : [],
      outletCodes.length ? dbMaster.select({ kodeOutlet: leadTimeOutlet.kodeOutlet, leadTimeHari: leadTimeOutlet.leadTimeHari }).from(leadTimeOutlet).where(inArray(leadTimeOutlet.kodeOutlet, outletCodes)) : [],
    ]);
    const skuMap = new Map(skuRows.map((r) => [r.kodeBarang, r.namaBarang]));
    const outletMap = new Map(outletRows.map((r) => [r.kodeOutlet, r.namaOutlet]));
    const leadMap = new Map(leadRows.map((r) => [r.kodeOutlet, Number(r.leadTimeHari) || 0]));

    const pic = session.namaLengkap || session.username;
    let success = 0;
    const errors: Array<{ row: number; noDo?: string; error: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      const noDo = String(r.no_do ?? '').trim();
      const kodeBarang = String(r.kode_barang ?? '').trim();
      const kodeOutlet = String(r.outlet ?? '').trim();
      const qty = normalizeNumber(r.qty, NaN);
      if (!noDo) { errors.push({ row: i + 2, error: 'no_do wajib diisi.' }); continue; }
      if (!kodeBarang) { errors.push({ row: i + 2, noDo, error: 'kode_barang wajib diisi.' }); continue; }
      if (!skuMap.has(kodeBarang)) { errors.push({ row: i + 2, noDo, error: `SKU ${kodeBarang} tidak ditemukan.` }); continue; }
      if (!kodeOutlet) { errors.push({ row: i + 2, noDo, error: 'outlet wajib diisi.' }); continue; }
      if (!Number.isFinite(qty) || qty <= 0) { errors.push({ row: i + 2, noDo, error: 'qty harus lebih dari 0.' }); continue; }

      const tanggal = normalizeDateToWitaIso(r.tanggal) || getTodayWitaIso();
      try {
        await db.insert(outboundLog).values({
          noDo,
          tanggalOrder: tanggal,
          kodeOutlet,
          namaOutlet: outletMap.get(kodeOutlet) || kodeOutlet,
          kodeBarang,
          namaBarang: skuMap.get(kodeBarang) || null,
          qty: String(qty),
          status: 'DRAFT',
          ekspedisi: String(r.ekspedisi ?? '').trim() || null,
          leadTimeHari: leadMap.has(kodeOutlet) ? leadMap.get(kodeOutlet) : null,
          pic,
          catatan: String(r.catatan ?? '').trim() || null,
        });
        success += 1;
      } catch (insertError) {
        errors.push({ row: i + 2, noDo, error: insertError instanceof Error ? insertError.message : 'Gagal menyimpan baris.' });
      }
    }

    return NextResponse.json({ ok: true, entity, summary: { success, failed: errors.length }, errors });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal import outbound.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
