import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { masterBarang } from '@/db/schema/warehouse';
import { normalizeNumber } from '@/lib/normalize';
import { canManageUsers } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ entity: string; kodeBarang: string }> }
) {
  try {
    const { entity: entityParam, kodeBarang: kodeBarangParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db } = ctx;

    const kodeBarang = decodeURIComponent(String(kodeBarangParam || '')).trim();
    if (!kodeBarang) {
      return NextResponse.json({ error: 'SKU tidak ditemukan' }, { status: 404 });
    }

    const rows = await db
      .select({
        kodeBarang: masterBarang.kodeBarang,
        namaBarang: masterBarang.namaBarang,
        satuan: masterBarang.satuan,
        stokAwal: masterBarang.stokAwal,
        aktif: masterBarang.aktif,
      })
      .from(masterBarang)
      .where(eq(masterBarang.kodeBarang, kodeBarang))
      .limit(1);

    const row = rows[0];
    if (!row) {
      return NextResponse.json({ error: 'SKU tidak ditemukan' }, { status: 404 });
    }

    return NextResponse.json({
      kodeBarang: row.kodeBarang,
      namaBarang: row.namaBarang,
      satuan: row.satuan,
      stokAwal: Number(row.stokAwal) || 0,
      aktif: row.aktif,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { error: 'Gagal memuat data SKU.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}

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
      return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat mengubah data stok.', 403);
    }

    const kodeBarang = decodeURIComponent(String(kodeBarangParam || '')).trim();
    if (!kodeBarang) return jsonError('kodeBarang wajib diisi.');

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const hasMinStok = body.minStok !== undefined && body.minStok !== null && body.minStok !== '';
    const hasHppSatuan = body.hppSatuan !== undefined && body.hppSatuan !== null && body.hppSatuan !== '';
    const hasStokAwal = body.stokAwal !== undefined && body.stokAwal !== null && body.stokAwal !== '';
    if (!hasMinStok && !hasHppSatuan && !hasStokAwal) {
      return jsonError('minStok, hppSatuan, atau stokAwal wajib diisi.');
    }

    if (hasStokAwal) {
      const role = String(session.role ?? '').trim().toUpperCase();
      if (!['SPV', 'SUPERVISOR', 'HOD'].includes(role)) {
        return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat mengubah saldo awal.', 403);
      }
    }

    let minStok: number | null = null;
    if (hasMinStok) {
      minStok = normalizeNumber(body.minStok, NaN);
      if (!Number.isFinite(minStok) || minStok < 0) {
        return jsonError('minStok harus berupa angka >= 0.');
      }
    }

    let hppSatuan: number | null = null;
    if (hasHppSatuan) {
      hppSatuan = normalizeNumber(body.hppSatuan, NaN);
      if (!Number.isFinite(hppSatuan) || hppSatuan < 0) {
        return jsonError('hppSatuan harus berupa angka >= 0.');
      }
    }

    let stokAwal: number | null = null;
    if (hasStokAwal) {
      stokAwal = normalizeNumber(body.stokAwal, NaN);
      if (!Number.isFinite(stokAwal) || stokAwal < 0) {
        return jsonError('stokAwal harus berupa angka >= 0.');
      }
    }

    const existing = await db
      .select({
        kodeBarang: masterBarang.kodeBarang,
        namaBarang: masterBarang.namaBarang,
        minStok: masterBarang.minStok,
        hppSatuan: masterBarang.hppSatuan,
        stokAwal: masterBarang.stokAwal,
      })
      .from(masterBarang)
      .where(eq(masterBarang.kodeBarang, kodeBarang))
      .limit(1);
    const row = existing[0];
    if (!row) return jsonError(`SKU ${kodeBarang} tidak ditemukan.`, 404);

    const updates: { updatedAt: Date; minStok?: string; hppSatuan?: string; stokAwal?: string } = { updatedAt: new Date() };
    if (minStok !== null) updates.minStok = String(minStok);
    if (hppSatuan !== null) updates.hppSatuan = String(hppSatuan);
    if (stokAwal !== null) updates.stokAwal = String(stokAwal);

    const updated = await db
      .update(masterBarang)
      .set(updates)
      .where(eq(masterBarang.kodeBarang, kodeBarang))
      .returning({
        kodeBarang: masterBarang.kodeBarang,
        namaBarang: masterBarang.namaBarang,
        satuan: masterBarang.satuan,
        kategori: masterBarang.kategori,
        stokAwal: masterBarang.stokAwal,
        minStok: masterBarang.minStok,
        hppSatuan: masterBarang.hppSatuan,
        aktif: masterBarang.aktif,
      });

    const out = updated[0];
    return NextResponse.json({
      ok: true,
      entity,
      row: out
        ? {
            ...out,
            stokAwal: Number(out.stokAwal) || 0,
            minStok: Number(out.minStok) || 0,
            hppSatuan: Number(out.hppSatuan) || 0,
          }
        : { kodeBarang, namaBarang: row.namaBarang, stokAwal: stokAwal ?? (Number(row.stokAwal) || 0), minStok, hppSatuan },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal memperbarui minimum stok / HPP.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
