import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { masterBarang } from '@/db/schema/warehouse';
import { normalizeNumber } from '@/lib/normalize';
import { canManageUsers } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ entity: string; kodeBarang: string }> }
) {
  try {
    const { entity: entityParam, kodeBarang: kodeBarangParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;

    if (!canManageUsers(session.role)) {
      return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat mengubah minimum stok.', 403);
    }

    const kodeBarang = decodeURIComponent(String(kodeBarangParam || '')).trim();
    if (!kodeBarang) return jsonError('kodeBarang wajib diisi.');

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const minStok = normalizeNumber(body.minStok, NaN);
    if (!Number.isFinite(minStok) || minStok < 0) {
      return jsonError('minStok harus berupa angka >= 0.');
    }

    const existing = await db
      .select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang, minStok: masterBarang.minStok })
      .from(masterBarang)
      .where(eq(masterBarang.kodeBarang, kodeBarang))
      .limit(1);
    const row = existing[0];
    if (!row) return jsonError(`SKU ${kodeBarang} tidak ditemukan.`, 404);

    const updated = await db
      .update(masterBarang)
      .set({ minStok: String(minStok), updatedAt: new Date() })
      .where(eq(masterBarang.kodeBarang, kodeBarang))
      .returning({
        kodeBarang: masterBarang.kodeBarang,
        namaBarang: masterBarang.namaBarang,
        satuan: masterBarang.satuan,
        kategori: masterBarang.kategori,
        minStok: masterBarang.minStok,
        aktif: masterBarang.aktif,
      });

    const out = updated[0];
    return NextResponse.json({
      ok: true,
      entity,
      row: out
        ? { ...out, minStok: Number(out.minStok) || 0 }
        : { kodeBarang, namaBarang: row.namaBarang, minStok },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal memperbarui minimum stok.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
