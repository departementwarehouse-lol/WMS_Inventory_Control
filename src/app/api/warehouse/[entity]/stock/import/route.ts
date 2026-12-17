import { NextResponse } from 'next/server';

import { masterBarang } from '@/db/schema/warehouse';
import { normalizeNumber } from '@/lib/normalize';
import { canManageUsers } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

type ImportRow = {
  kode_barang?: unknown;
  nama_barang?: unknown;
  satuan?: unknown;
  kategori?: unknown;
  stok_awal?: unknown;
  min_stok?: unknown;
  hpp_satuan?: unknown;
  aktif?: unknown;
};

function cleanText(v: unknown): string {
  return String(v ?? '').trim();
}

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
      return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat import data stok.', 403);
    }

    const body = await request.json().catch(() => null) as { rows?: ImportRow[] } | null;
    const rows = Array.isArray(body?.rows) ? (body?.rows as ImportRow[]) : null;
    if (!rows) return jsonError('Body JSON tidak valid. Harus berisi { rows: [...] }.');
    if (rows.length === 0) return jsonError('Tidak ada baris untuk diimport.');
    if (rows.length > 1000) return jsonError('Maksimal 1000 baris per import.');

    let success = 0;
    const errors: Array<{ row: number; kodeBarang?: string; error: string }> = [];

    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i] ?? {};
      const rowNum = i + 2; // asumsi baris 1 header CSV
      const kodeBarang = cleanText(r.kode_barang);
      const namaBarang = cleanText(r.nama_barang);
      const satuan = cleanText(r.satuan) || 'PCS';
      const kategori = cleanText(r.kategori) || null;
      const stokAwal = normalizeNumber(r.stok_awal, 0);
      const minStok = normalizeNumber(r.min_stok, 0);
      const hppRaw = cleanText(r.hpp_satuan);
      const hasHpp = hppRaw !== '';
      const hppSatuan = hasHpp ? normalizeNumber(r.hpp_satuan, NaN) : null;
      const aktifRaw = cleanText(r.aktif).toLowerCase();
      const aktif = aktifRaw === '' ? true : !['false', '0', 'tidak', 'no', 'nonaktif'].includes(aktifRaw);

      if (!kodeBarang) {
        errors.push({ row: rowNum, error: 'kode_barang wajib diisi.' });
        continue;
      }
      if (!namaBarang) {
        errors.push({ row: rowNum, kodeBarang, error: 'nama_barang wajib diisi.' });
        continue;
      }
      if (!Number.isFinite(stokAwal) || !Number.isFinite(minStok) || minStok < 0) {
        errors.push({ row: rowNum, kodeBarang, error: 'stok_awal/min_stok tidak valid (min_stok >= 0).' });
        continue;
      }
      if (hasHpp && (!Number.isFinite(hppSatuan) || (hppSatuan as number) < 0)) {
        errors.push({ row: rowNum, kodeBarang, error: 'hpp_satuan tidak valid (harus angka >= 0).' });
        continue;
      }

      try {
        await db
          .insert(masterBarang)
          .values({
            kodeBarang,
            namaBarang,
            kategori,
            satuan,
            stokAwal: String(stokAwal),
            minStok: String(minStok),
            ...(hasHpp ? { hppSatuan: String(hppSatuan) } : {}),
            aktif,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: masterBarang.kodeBarang,
            set: {
              namaBarang,
              kategori,
              satuan,
              stokAwal: String(stokAwal),
              minStok: String(minStok),
              ...(hasHpp ? { hppSatuan: String(hppSatuan) } : {}),
              aktif,
              updatedAt: new Date(),
            },
          });
        success += 1;
      } catch (e) {
        const msg = e instanceof Error ? e.message : 'Gagal menyimpan baris.';
        errors.push({ row: rowNum, kodeBarang, error: msg });
      }
    }

    return NextResponse.json({
      ok: true,
      entity,
      summary: { total: rows.length, success, failed: errors.length },
      errors: errors.slice(0, 50),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal import data stok.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
