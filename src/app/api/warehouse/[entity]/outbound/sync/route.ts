import { timingSafeEqual } from 'node:crypto';
import { and, inArray, or, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { getWarehouseDb } from '@/db';
import { masterBarang, outboundLog } from '@/db/schema/warehouse';
import { normalizeWarehouseEntity } from '@/lib/entity';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';

type SyncError = { row: number; nomorPo?: string; sku?: string; error: string };

type SyncCandidate = {
  row: number;
  noDo: string;
  sku: string;
  outlet: string;
  tanggal: string;
  tipeModul: string | null;
  qty: number;
  poUpper: string;
  skuUpper: string;
  key: string;
};

function jsonError(message: string, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

function isAuthorized(request: Request): boolean {
  const expected = process.env.OUTBOUND_SYNC_SECRET;
  if (!expected) return false;
  const provided = request.headers.get('x-sync-secret');
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function duplicateKey(nomorPo: unknown, sku: unknown, tanggal: unknown): string {
  return `${String(nomorPo ?? '').trim().toUpperCase()}|${String(sku ?? '').trim().toUpperCase()}|${String(tanggal ?? '').trim()}`;
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  if (!isAuthorized(request)) {
    return jsonError('Unauthorized. Header x-sync-secret tidak valid.', 401);
  }

  try {
    const { entity: entityParam } = await params;
    let entity: ReturnType<typeof normalizeWarehouseEntity>;
    try {
      entity = normalizeWarehouseEntity(entityParam);
    } catch {
      return jsonError('Entity tidak valid. Gunakan EPIC atau GEA.', 400);
    }

    const body = await request.json().catch(() => null) as { rows?: unknown } | null;
    if (!body || !Array.isArray(body.rows)) {
      return jsonError('Body JSON tidak valid. Harus berisi { rows: [...] }.', 400);
    }

    const rawRows = body.rows;
    const received = rawRows.length;
    if (received === 0) {
      return NextResponse.json({ ok: true, received: 0, inserted: 0, skipped: 0, errors: [] });
    }

    const db = getWarehouseDb(entity);
    const errors: SyncError[] = [];
    const candidates: SyncCandidate[] = [];

    rawRows.forEach((raw, index) => {
      const rowNumber = index + 2;
      if (!raw || typeof raw !== 'object') {
        errors.push({ row: rowNumber, error: 'Format baris tidak valid.' });
        return;
      }
      const r = raw as Record<string, unknown>;
      const nomorPo = String(r.nomorPo ?? '').trim();
      const sku = String(r.sku ?? '').trim();
      const outlet = String(r.outlet ?? '').trim();
      const tanggalRaw = String(r.tanggal ?? '').trim();
      const tanggal = normalizeDateToWitaIso(tanggalRaw);
      const qty = normalizeNumber(r.kuantitas, NaN);
      const tipeModul = String(r.tipeModul ?? '').trim() || null;

      if (!nomorPo) {
        errors.push({ row: rowNumber, error: 'nomorPo wajib diisi.' });
        return;
      }
      if (!sku) {
        errors.push({ row: rowNumber, nomorPo, error: 'sku wajib diisi.' });
        return;
      }
      if (!outlet) {
        errors.push({ row: rowNumber, nomorPo, sku, error: 'outlet wajib diisi.' });
        return;
      }
      if (!tanggal) {
        errors.push({ row: rowNumber, nomorPo, sku, error: 'tanggal tidak valid.' });
        return;
      }
      if (!Number.isFinite(qty) || qty <= 0) {
        errors.push({ row: rowNumber, nomorPo, sku, error: 'kuantitas harus lebih dari 0.' });
        return;
      }

      const poUpper = nomorPo.toUpperCase();
      const skuUpper = sku.toUpperCase();
      candidates.push({
        row: rowNumber,
        noDo: nomorPo,
        sku,
        outlet,
        tanggal,
        tipeModul,
        qty,
        poUpper,
        skuUpper,
        key: duplicateKey(poUpper, skuUpper, tanggal),
      });
    });

    if (candidates.length === 0) {
      return NextResponse.json({ ok: true, received, inserted: 0, skipped: 0, errors });
    }

    const existingKeys = new Set<string>();
    const matchConditions = candidates.map((c) => and(
      sql`upper(trim(${outboundLog.noDo})) = ${c.poUpper}`,
      sql`upper(trim(${outboundLog.kodeBarang})) = ${c.skuUpper}`,
      sql`upper(trim(${outboundLog.tanggalOrder})) = ${c.tanggal}`
    ));
    const existingRows = await db
      .select({
        noDo: outboundLog.noDo,
        kodeBarang: outboundLog.kodeBarang,
        tanggalOrder: outboundLog.tanggalOrder,
      })
      .from(outboundLog)
      .where(or(...matchConditions));
    for (const row of existingRows) {
      existingKeys.add(duplicateKey(row.noDo, row.kodeBarang, row.tanggalOrder));
    }

    const uniqueSkuUpper = Array.from(new Set(candidates.map((c) => c.skuUpper)));
    const masterRows = await db
      .select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang })
      .from(masterBarang)
      .where(inArray(sql`upper(trim(${masterBarang.kodeBarang}))`, uniqueSkuUpper));
    const masterNameBySku = new Map<string, string>();
    for (const row of masterRows) {
      masterNameBySku.set(String(row.kodeBarang).trim().toUpperCase(), row.namaBarang);
    }

    const seenKeys = new Set(existingKeys);
    const toInsert: Array<{ row: number; values: Record<string, unknown> }> = [];
    let skipped = 0;

    for (const c of candidates) {
      if (seenKeys.has(c.key)) {
        skipped += 1;
        continue;
      }
      seenKeys.add(c.key);
      toInsert.push({
        row: c.row,
        values: {
          noDo: c.noDo,
          tanggalOrder: c.tanggal,
          tanggalPick: c.tanggal,
          kodeOutlet: c.outlet,
          namaOutlet: c.outlet,
          kodeBarang: c.sku,
          namaBarang: masterNameBySku.get(c.skuUpper) || c.tipeModul || null,
          qty: String(c.qty),
          status: 'PICKED',
        },
      });
    }

    let inserted = 0;
    for (const item of toInsert) {
      try {
        await db.insert(outboundLog).values(item.values as typeof outboundLog.$inferInsert);
        inserted += 1;
      } catch (insertError) {
        errors.push({
          row: item.row,
          nomorPo: String(item.values.noDo),
          sku: String(item.values.kodeBarang),
          error: insertError instanceof Error ? insertError.message : 'Gagal menyimpan baris.',
        });
      }
    }

    return NextResponse.json({ ok: true, received, inserted, skipped, errors });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal sinkronisasi outbound.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
