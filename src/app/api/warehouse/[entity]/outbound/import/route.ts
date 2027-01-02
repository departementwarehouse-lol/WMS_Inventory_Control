import { inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbMaster } from '@/db';
import { masterBarang, outboundLog } from '@/db/schema/warehouse';
import {
  findResolvedOutlet,
  normalizeOutletKey,
  resolveOutletsAndLeadTimes,
} from '@/lib/lead-time-resolver';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { autoRegisterOutletAndLeadTime, type AutoRegisterOutletResult } from '@/lib/outlet-auto-register';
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
    const rawOutlets = rows.map((r) => String(r.outlet ?? '').trim()).filter(Boolean);
    const [skuRows, resolvedOutlets] = await Promise.all([
      codes.length ? db.select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang }).from(masterBarang).where(inArray(masterBarang.kodeBarang, codes)) : [],
      resolveOutletsAndLeadTimes(dbMaster, rawOutlets),
    ]);
    const skuMap = new Map(skuRows.map((r) => [r.kodeBarang, r.namaBarang]));

    const pic = session.namaLengkap || session.username;
    let success = 0;
    const errors: Array<{ row: number; noDo?: string; error: string }> = [];
    const autoRegisteredCache = new Map<string, AutoRegisterOutletResult>();

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      const noDo = String(r.no_do ?? '').trim();
      const kodeBarang = String(r.kode_barang ?? '').trim();
      const kodeOutletRaw = String(r.outlet ?? '').trim();
      const qty = normalizeNumber(r.qty, NaN);
      if (!noDo) { errors.push({ row: i + 2, error: 'no_do wajib diisi.' }); continue; }
      if (!kodeBarang) { errors.push({ row: i + 2, noDo, error: 'kode_barang wajib diisi.' }); continue; }
      if (!skuMap.has(kodeBarang)) { errors.push({ row: i + 2, noDo, error: `SKU ${kodeBarang} tidak ditemukan.` }); continue; }
      if (!kodeOutletRaw) { errors.push({ row: i + 2, noDo, error: 'outlet wajib diisi.' }); continue; }
      if (!Number.isFinite(qty) || qty <= 0) { errors.push({ row: i + 2, noDo, error: 'qty harus lebih dari 0.' }); continue; }

      const tanggal = normalizeDateToWitaIso(r.tanggal) || getTodayWitaIso();
      try {
        const resolvedOutlet = findResolvedOutlet(resolvedOutlets, kodeOutletRaw);
        let autoResult: AutoRegisterOutletResult | null = null;
        if (!resolvedOutlet?.foundInMaster) {
          const cacheKey = normalizeOutletKey(kodeOutletRaw);
          autoResult = autoRegisteredCache.get(cacheKey) ?? null;
          if (!autoResult) {
            autoResult = await autoRegisterOutletAndLeadTime(dbMaster, {
              entity,
              rawOutlet: kodeOutletRaw,
              kotaKab:
                typeof r.kota_kab === 'string'
                  ? r.kota_kab
                  : typeof r.kotaKab === 'string'
                    ? r.kotaKab
                    : null,
              provinsi: typeof r.provinsi === 'string' ? r.provinsi : null,
            });
            if (cacheKey) autoRegisteredCache.set(cacheKey, autoResult);
          }
        }
        const canonicalKodeOutlet = autoResult?.kodeOutlet || resolvedOutlet?.kodeOutlet || kodeOutletRaw;
        const canonicalNamaOutlet =
          autoResult?.namaOutlet ||
          (resolvedOutlet?.foundInMaster
            ? resolvedOutlet.namaOutlet
            : (resolvedOutlet?.namaOutlet || kodeOutletRaw));
        const leadTimeHari = resolvedOutlet?.leadTimeHari ?? autoResult?.leadTimeHari ?? null;

        await db.insert(outboundLog).values({
          noDo,
          tanggalOrder: tanggal,
          kodeOutlet: canonicalKodeOutlet,
          namaOutlet: canonicalNamaOutlet,
          kodeBarang,
          namaBarang: skuMap.get(kodeBarang) || null,
          qty: String(qty),
          status: 'DRAFT',
          ekspedisi: String(r.ekspedisi ?? '').trim() || null,
          leadTimeHari,
          pic,
          catatan: String(r.catatan ?? '').trim() || null,
        });
        success += 1;
      } catch (insertError) {
        errors.push({ row: i + 2, noDo, error: insertError instanceof Error ? insertError.message : 'Gagal menyimpan baris.' });
      }
    }

    const warnings: Array<{ code: string; outlet: string; message: string }> = [];

    return NextResponse.json({
      ok: true,
      entity,
      summary: { success, failed: errors.length, warnings: warnings.length },
      errors,
      warnings,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal import outbound.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
