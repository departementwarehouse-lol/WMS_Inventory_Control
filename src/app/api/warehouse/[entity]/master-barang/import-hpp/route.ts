import { eq, inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { masterBarang } from '@/db/schema/warehouse';
import { extractHppImportFields, parseHppImportValue } from '@/lib/hpp-import';
import { canManageUsers } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

const MAX_ROWS = 1000;

type ImportError = { row: number; kodeBarang?: string; error: string };

export async function POST(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;

    if (!canManageUsers(session.role)) {
      return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat mengimport HPP.', 403);
    }

    const body = await request.json().catch(() => null) as { rows?: unknown[]; items?: unknown[] } | null;
    const rawRows = Array.isArray(body?.rows)
      ? body!.rows
      : Array.isArray(body?.items)
        ? body!.items
        : null;
    if (!rawRows) return jsonError('Body JSON tidak valid. Harus berisi { rows: [...] }.');
    if (rawRows.length === 0) return jsonError('Tidak ada baris untuk diimport.');
    if (rawRows.length > MAX_ROWS) return jsonError(`Maksimal ${MAX_ROWS} baris per import.`);

    const errors: ImportError[] = [];
    const parsedRows: Array<{ row: number; kodeBarang: string; hppSatuan: number }> = [];
    let failed = 0;

    for (let i = 0; i < rawRows.length; i += 1) {
      const raw = rawRows[i];
      const row = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
      const { kodeBarang, hppRaw } = extractHppImportFields(row);
      if (!kodeBarang) {
        errors.push({ row: i + 2, error: 'kode_barang wajib diisi.' });
        failed += 1;
        continue;
      }
      const hppSatuan = parseHppImportValue(hppRaw);
      if (hppSatuan === null) {
        errors.push({ row: i + 2, kodeBarang, error: 'hpp_satuan tidak valid (harus angka >= 0).' });
        failed += 1;
        continue;
      }
      parsedRows.push({ row: i + 2, kodeBarang, hppSatuan });
    }

    let updated = 0;
    let skipped = 0;

    if (parsedRows.length > 0) {
      const codes = Array.from(new Set(parsedRows.map((r) => r.kodeBarang)));
      const existingRows = await db
        .select({ kodeBarang: masterBarang.kodeBarang })
        .from(masterBarang)
        .where(inArray(masterBarang.kodeBarang, codes));
      const existingSet = new Set(existingRows.map((r) => r.kodeBarang));
      const now = new Date();

      // NOTE: neon-http driver tidak mendukung interactive transaction;
      // update dilakukan berurutan per SKU (aman untuk batch import).
      for (const item of parsedRows) {
        if (!existingSet.has(item.kodeBarang)) {
          skipped += 1;
          errors.push({
            row: item.row,
            kodeBarang: item.kodeBarang,
            error: `SKU ${item.kodeBarang} tidak ditemukan di master_barang.`,
          });
          continue;
        }
        try {
          const result = await db
            .update(masterBarang)
            .set({ hppSatuan: String(item.hppSatuan), updatedAt: now })
            .where(eq(masterBarang.kodeBarang, item.kodeBarang))
            .returning({ kodeBarang: masterBarang.kodeBarang });
          if (result.length > 0) {
            updated += 1;
          } else {
            skipped += 1;
            errors.push({
              row: item.row,
              kodeBarang: item.kodeBarang,
              error: `SKU ${item.kodeBarang} tidak ditemukan di master_barang.`,
            });
          }
        } catch (updateError) {
          failed += 1;
          errors.push({
            row: item.row,
            kodeBarang: item.kodeBarang,
            error: updateError instanceof Error ? updateError.message : 'Gagal memperbarui HPP.',
          });
        }
      }
    }

    errors.sort((a, b) => a.row - b.row);

    return NextResponse.json({
      ok: true,
      entity,
      updated,
      skipped,
      failed,
      total: rawRows.length,
      errors,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      {
        ok: false,
        error: 'Gagal import HPP.',
        detail: process.env.NODE_ENV === 'production' ? undefined : message,
      },
      { status: 500 }
    );
  }
}
