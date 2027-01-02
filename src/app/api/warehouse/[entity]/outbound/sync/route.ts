import { timingSafeEqual } from 'node:crypto';
import { and, inArray, or, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbMaster, getWarehouseDb } from '@/db';
import { masterBarang, outboundLog } from '@/db/schema/warehouse';
import { normalizeWarehouseEntity } from '@/lib/entity';
import {
  findResolvedOutlet,
  normalizeOutletKey,
  resolveOutletsAndLeadTimes,
} from '@/lib/lead-time-resolver';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { autoRegisterOutletAndLeadTime, type AutoRegisterOutletResult } from '@/lib/outlet-auto-register';
import { saveOutboundSyncWarnings } from '@/lib/outbound-sync-warnings';

type SyncError = { row: number; nomorPo?: string; sku?: string; error: string };

type ChangedRowWarning = {
  noDo: string;
  sku: string;
  tanggal: string;
  status: string;
  qtyDb: number | null;
  qtySheet: number;
  outletDb: string;
  outletSheet: string;
  action: 'manual_review';
  message: string;
};

type MissingInSheetWarning = {
  id: number;
  noDo: string;
  sku: string;
  tanggal: string;
  qty: number | null;
  status: string;
  outlet: string;
};

type SyncWarnings = {
  changedCount: number;
  missingCount: number;
  changed: ChangedRowWarning[];
  missingInSheet: MissingInSheetWarning[];
};

const MAX_WARNING_ITEMS = 100;

function emptyWarnings(): SyncWarnings {
  return { changedCount: 0, missingCount: 0, changed: [], missingInSheet: [] };
}

function toWarningList<T>(items: T[]): { count: number; list: T[] } {
  return { count: items.length, list: items.slice(0, MAX_WARNING_ITEMS) };
}

function normalizeOutlet(value: unknown): string {
  return String(value ?? '').trim();
}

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
      return NextResponse.json({ ok: true, received: 0, inserted: 0, skipped: 0, errors: [], warnings: emptyWarnings(), outletWarnings: [] });
    }

    const db = getWarehouseDb(entity);
    const errors: SyncError[] = [];
    const candidates: SyncCandidate[] = [];
    const payloadKeys = new Set<string>();
    const syncedDates = new Set<string>();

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

      // Track every identifiable key/date sent from GSheet, even rows that later fail
      // validation, so they are not falsely reported as missing from the sheet.
      if (nomorPo && sku && tanggal) {
        payloadKeys.add(duplicateKey(nomorPo, sku, tanggal));
        syncedDates.add(tanggal);
      }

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

    const existingKeys = new Set<string>();
    const existingByKey = new Map<string, Array<{
      noDo: string;
      kodeBarang: string;
      tanggalOrder: string;
      qty: string;
      kodeOutlet: string;
      namaOutlet: string | null;
      status: string;
    }>>();
    const changedWarnings: ChangedRowWarning[] = [];
    const missingWarnings: MissingInSheetWarning[] = [];

    if (candidates.length > 0) {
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
          qty: outboundLog.qty,
          kodeOutlet: outboundLog.kodeOutlet,
          namaOutlet: outboundLog.namaOutlet,
          status: outboundLog.status,
        })
        .from(outboundLog)
        .where(or(...matchConditions));
      for (const row of existingRows) {
        const key = duplicateKey(row.noDo, row.kodeBarang, row.tanggalOrder);
        existingKeys.add(key);
        const bucket = existingByKey.get(key);
        if (bucket) bucket.push(row);
        else existingByKey.set(key, [row]);
      }

      // Compare incoming GSheet values against existing DB rows (warning only, no overwrite).
      for (const c of candidates) {
        const matches = existingByKey.get(c.key);
        if (!matches) continue;
        const outletSheet = normalizeOutlet(c.outlet);
        const outletSheetKey = normalizeOutletKey(c.outlet);
        for (const row of matches) {
          const qtyDbNumber = Number(row.qty);
          const qtyDb = Number.isFinite(qtyDbNumber) ? qtyDbNumber : null;
          const qtyDiff = qtyDb === null || Math.abs(qtyDb - c.qty) > 1e-9;
          const kodeOutletDb = normalizeOutlet(row.kodeOutlet);
          const namaOutletDb = normalizeOutlet(row.namaOutlet);
          const outletDb = kodeOutletDb || namaOutletDb;
          const dbOutletKeys = [
            normalizeOutletKey(row.kodeOutlet),
            normalizeOutletKey(row.namaOutlet),
          ].filter(Boolean);
          // Cocokkan dengan kunci ternormalisasi ke kode maupun nama agar sheet yang
          // menulis nama outlet tidak memicu warning palsu saat DB menyimpan kode kanonik.
          const outletDiff =
            outletSheetKey !== '' &&
            dbOutletKeys.length > 0 &&
            !dbOutletKeys.includes(outletSheetKey);
          if (!qtyDiff && !outletDiff) continue;

          const status = String(row.status ?? '');
          const isLocked = status === 'DISPATCHED' || status === 'DELIVERED';
          changedWarnings.push({
            noDo: row.noDo,
            sku: row.kodeBarang,
            tanggal: row.tanggalOrder,
            status,
            qtyDb,
            qtySheet: c.qty,
            outletDb,
            outletSheet,
            action: 'manual_review',
            message: isLocked
              ? `Baris berstatus ${status} tidak diubah otomatis. Nilai qty/outlet di GSheet berbeda dari DB dan perlu review manual.`
              : 'Data berbeda di GSheet (qty/outlet). Tidak di-overwrite otomatis agar tetap dalam kontrol SPV/HOD.',
          });
        }
      }
    }

    // Detect rows that exist in DB on dates present in this sync payload but are no longer
    // sent from GSheet. Never delete them automatically; only report as warnings.
    if (syncedDates.size > 0) {
      const syncedDateList = Array.from(syncedDates);
      const dateRows = await db
        .select({
          id: outboundLog.id,
          noDo: outboundLog.noDo,
          kodeBarang: outboundLog.kodeBarang,
          tanggalOrder: outboundLog.tanggalOrder,
          qty: outboundLog.qty,
          status: outboundLog.status,
          kodeOutlet: outboundLog.kodeOutlet,
          namaOutlet: outboundLog.namaOutlet,
        })
        .from(outboundLog)
        .where(inArray(outboundLog.tanggalOrder, syncedDateList));
      for (const row of dateRows) {
        const key = duplicateKey(row.noDo, row.kodeBarang, row.tanggalOrder);
        if (payloadKeys.has(key)) continue;
        const qtyNumber = Number(row.qty);
        missingWarnings.push({
          id: row.id,
          noDo: row.noDo,
          sku: row.kodeBarang,
          tanggal: row.tanggalOrder,
          qty: Number.isFinite(qtyNumber) ? qtyNumber : null,
          status: row.status,
          outlet: normalizeOutlet(row.namaOutlet) || normalizeOutlet(row.kodeOutlet),
        });
      }
    }

    const changedSummary = toWarningList(changedWarnings);
    const missingSummary = toWarningList(missingWarnings);
    const warnings: SyncWarnings = {
      changedCount: changedSummary.count,
      missingCount: missingSummary.count,
      changed: changedSummary.list,
      missingInSheet: missingSummary.list,
    };

    // Persist latest sync warnings for the web UI (best-effort; never break sync response).
    try {
      await saveOutboundSyncWarnings(entity, warnings);
    } catch {
      // Ignore persistence failure so the Apps Script sync trigger stays reliable.
    }

    if (candidates.length === 0) {
      return NextResponse.json({ ok: true, received, inserted: 0, skipped: 0, errors, warnings, outletWarnings: [] });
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

    const resolvedOutlets = await resolveOutletsAndLeadTimes(
      dbMaster,
      candidates.map((c) => c.outlet)
    );
    const autoRegisteredCache = new Map<string, AutoRegisterOutletResult>();

    const seenKeys = new Set(existingKeys);
    const toInsert: Array<{ row: number; values: Record<string, unknown> }> = [];
    let skipped = 0;

    for (const c of candidates) {
      if (seenKeys.has(c.key)) {
        skipped += 1;
        continue;
      }
      seenKeys.add(c.key);
      const resolvedOutlet = findResolvedOutlet(resolvedOutlets, c.outlet);
      let autoResult: AutoRegisterOutletResult | null = null;
      if (!resolvedOutlet?.foundInMaster) {
        const cacheKey = normalizeOutletKey(c.outlet);
        autoResult = autoRegisteredCache.get(cacheKey) ?? null;
        if (!autoResult) {
          autoResult = await autoRegisterOutletAndLeadTime(dbMaster, {
            entity,
            rawOutlet: c.outlet,
          });
          if (cacheKey) autoRegisteredCache.set(cacheKey, autoResult);
        }
      }
      const canonicalKodeOutlet = autoResult?.kodeOutlet || resolvedOutlet?.kodeOutlet || c.outlet;
      const canonicalNamaOutlet =
        autoResult?.namaOutlet ||
        (resolvedOutlet?.foundInMaster
          ? resolvedOutlet.namaOutlet
          : (resolvedOutlet?.namaOutlet || c.outlet));
      const leadTimeHari = resolvedOutlet?.leadTimeHari ?? autoResult?.leadTimeHari ?? null;
      toInsert.push({
        row: c.row,
        values: {
          noDo: c.noDo,
          tanggalOrder: c.tanggal,
          tanggalPick: c.tanggal,
          kodeOutlet: canonicalKodeOutlet,
          namaOutlet: canonicalNamaOutlet,
          kodeBarang: c.sku,
          namaBarang: masterNameBySku.get(c.skuUpper) || c.tipeModul || null,
          qty: String(c.qty),
          status: 'PICKED',
          leadTimeHari,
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

    const outletWarnings: Array<{ code: string; outlet: string; message: string }> = [];

    return NextResponse.json({ ok: true, received, inserted, skipped, errors, warnings, outletWarnings });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal sinkronisasi outbound.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
