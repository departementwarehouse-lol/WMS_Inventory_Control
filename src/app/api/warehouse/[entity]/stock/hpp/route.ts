import { eq, inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { masterBarang } from '@/db/schema/warehouse';
import { normalizeNumber } from '@/lib/normalize';
import { canManageUsers } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

type HppItem = { kodeBarang?: unknown; hppSatuan?: unknown };

const MAX_HPP = 999_999_999_999_999.99;

export async function POST(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  let entityForLog = 'UNKNOWN';
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    entityForLog = entity;

    if (!canManageUsers(session.role)) {
      return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat mengubah HPP satuan.', 403);
    }

    const body = await request.json().catch(() => null) as { items?: HppItem[] } | null;
    const items = Array.isArray(body?.items) ? (body!.items as HppItem[]) : null;
    if (!items) return jsonError('Body JSON tidak valid. Harus berisi { items: [...] }.');
    if (items.length === 0) return jsonError('Tidak ada item HPP untuk diperbarui.');
    if (items.length > 1000) return jsonError('Maksimal 1000 item per permintaan.');

    const normalized: Array<{ kodeBarang: string; hppSatuan: number }> = [];
    const seen = new Set<string>();
    for (let i = 0; i < items.length; i += 1) {
      const raw = items[i] ?? {};
      const kodeBarang = String(raw.kodeBarang ?? '').trim();
      if (!kodeBarang) return jsonError(`Item #${i + 1}: kodeBarang wajib diisi.`);
      if (seen.has(kodeBarang)) return jsonError(`Item #${i + 1}: kodeBarang "${kodeBarang}" duplikat dalam permintaan.`);
      seen.add(kodeBarang);

      const hppSatuan = normalizeNumber(raw.hppSatuan, NaN);
      if (!Number.isFinite(hppSatuan) || hppSatuan < 0) {
        return jsonError(`Item #${i + 1} (${kodeBarang}): hppSatuan harus angka >= 0.`);
      }
      if (hppSatuan > MAX_HPP) {
        return jsonError(`Item #${i + 1} (${kodeBarang}): hppSatuan melebihi batas numeric(18,2).`);
      }
      const rounded = Math.round((hppSatuan + Number.EPSILON) * 100) / 100;
      normalized.push({ kodeBarang, hppSatuan: rounded });
    }

    // NOTE: neon-http driver does not support interactive db.transaction().
    // Use sequential updates (compatible with neon-http). Each update is its own statement.
    const codes = normalized.map((n) => n.kodeBarang);
    const existing = await db
      .select({ kodeBarang: masterBarang.kodeBarang })
      .from(masterBarang)
      .where(inArray(masterBarang.kodeBarang, codes));
    const existingSet = new Set(existing.map((r) => r.kodeBarang));

    const skipped: Array<{ kodeBarang: string; reason: string }> = [];
    let updated = 0;
    const now = new Date();

    for (const item of normalized) {
      if (!existingSet.has(item.kodeBarang)) {
        skipped.push({ kodeBarang: item.kodeBarang, reason: 'SKU tidak ditemukan' });
        continue;
      }
      const rows = await db
        .update(masterBarang)
        .set({ hppSatuan: String(item.hppSatuan), updatedAt: now })
        .where(eq(masterBarang.kodeBarang, item.kodeBarang))
        .returning({ kodeBarang: masterBarang.kodeBarang });
      if (rows.length > 0) updated += 1;
      else skipped.push({ kodeBarang: item.kodeBarang, reason: 'SKU tidak ditemukan' });
    }

    return NextResponse.json({
      ok: true,
      entity,
      updated,
      skipped,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error(`[warehouse][${entityForLog}] POST /stock/hpp failed:`, error);
    return NextResponse.json(
      { ok: false, error: 'Gagal memperbarui HPP satuan.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
