import { eq, inArray, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { masterBarang } from '@/db/schema/warehouse';
import { normalizeNumber } from '@/lib/normalize';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

type SaldoAwalItem = {
  kodeBarang?: unknown;
  stokAwal?: unknown;
};

type SaldoAwalError = {
  row: number;
  kodeBarang?: string;
  error: string;
};

const ALLOWED_ROLES = ['SPV', 'SUPERVISOR', 'HOD'];
const MAX_ITEMS = 500;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;

    const roleUpper = String(session.role ?? '').trim().toUpperCase();
    if (!ALLOWED_ROLES.includes(roleUpper)) {
      return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat import saldo awal.', 403);
    }

    const body = await request.json().catch(() => null) as { items?: unknown } | null;
    if (!body || !Array.isArray(body.items)) {
      return jsonError('Body JSON tidak valid. Harus berisi { items: [...] }.');
    }
    const items = body.items as SaldoAwalItem[];
    if (items.length > MAX_ITEMS) {
      return jsonError(`Maksimal ${MAX_ITEMS} baris per request.`);
    }

    const errors: SaldoAwalError[] = [];
    const validItems: Array<{ row: number; kodeBarang: string; kodeUpper: string; stokAwal: number }> = [];
    let skipped = 0;
    let notFound = 0;
    let updated = 0;
    const notFoundSkus: string[] = [];

    for (let i = 0; i < items.length; i += 1) {
      const item = items[i] ?? {};
      const row = i + 1;
      const kodeBarang = String(item.kodeBarang ?? '').trim();
      if (!kodeBarang) {
        skipped += 1;
        errors.push({ row, error: 'kodeBarang wajib diisi.' });
        continue;
      }
      const stokAwal = normalizeNumber(item.stokAwal, NaN);
      if (!Number.isFinite(stokAwal) || stokAwal < 0) {
        skipped += 1;
        errors.push({ row, kodeBarang, error: 'stokAwal harus berupa angka finite dan >= 0.' });
        continue;
      }
      validItems.push({
        row,
        kodeBarang,
        kodeUpper: kodeBarang.toUpperCase(),
        stokAwal,
      });
    }

    if (validItems.length > 0) {
      const uniqueUpper = Array.from(new Set(validItems.map((it) => it.kodeUpper)));
      const existingRows = await db
        .select({ kodeBarang: masterBarang.kodeBarang })
        .from(masterBarang)
        .where(inArray(sql`upper(trim(${masterBarang.kodeBarang}))`, uniqueUpper));
      const existingByUpper = new Map<string, string>();
      for (const row of existingRows) {
        existingByUpper.set(String(row.kodeBarang).trim().toUpperCase(), row.kodeBarang);
      }

      for (const item of validItems) {
        const actualKode = existingByUpper.get(item.kodeUpper);
        if (!actualKode) {
          notFound += 1;
          notFoundSkus.push(item.kodeBarang);
          errors.push({ row: item.row, kodeBarang: item.kodeBarang, error: `SKU ${item.kodeBarang} tidak ditemukan di master_barang.` });
          continue;
        }
        try {
          const result = await db
            .update(masterBarang)
            .set({ stokAwal: String(item.stokAwal), updatedAt: new Date() })
            .where(eq(masterBarang.kodeBarang, actualKode))
            .returning({ kodeBarang: masterBarang.kodeBarang });
          if (result.length === 0) {
            skipped += 1;
            errors.push({ row: item.row, kodeBarang: item.kodeBarang, error: `SKU ${item.kodeBarang} gagal diperbarui.` });
          } else {
            updated += 1;
          }
        } catch (updateError) {
          skipped += 1;
          const message = updateError instanceof Error ? updateError.message : 'Gagal memperbarui baris.';
          errors.push({ row: item.row, kodeBarang: item.kodeBarang, error: message });
        }
      }
    }

    return NextResponse.json({
      ok: true,
      entity,
      updated,
      skipped,
      notFound,
      notFoundSkus,
      errors,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal import saldo awal.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
