import { and, asc, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { inboundLog, masterBarang, outboundLog, stockOpname } from '@/db/schema/warehouse';
import { normalizeNumber } from '@/lib/normalize';
import { canManageUsers } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function cleanText(value: unknown): string {
  return String(value ?? '').trim();
}

function parseBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === 'boolean') return value;
  const s = String(value ?? '').trim().toLowerCase();
  if (['true', '1', 'yes', 'aktif', 'active'].includes(s)) return true;
  if (['false', '0', 'no', 'nonaktif', 'inactive'].includes(s)) return false;
  return fallback;
}

function mapRow(row: any) {
  return {
    id: row.id,
    kodeBarang: row.kodeBarang,
    namaBarang: row.namaBarang,
    kategori: row.kategori ?? null,
    satuan: row.satuan ?? 'PCS',
    stokAwal: toNum(row.stokAwal),
    minStok: toNum(row.minStok),
    hppSatuan: toNum(row.hppSatuan),
    aktif: Boolean(row.aktif),
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt ?? null,
  };
}

function validatePayload(body: Record<string, unknown>, partial: boolean) {
  const kodeBarang = cleanText(body.kodeBarang);
  const namaBarang = cleanText(body.namaBarang);
  const kategori = cleanText(body.kategori) || null;
  const satuan = cleanText(body.satuan) || (partial ? '' : 'PCS');
  const stokAwalRaw = body.stokAwal;
  const minStokRaw = body.minStok;
  const hppSatuanRaw = body.hppSatuan;
  const aktifRaw = body.aktif;

  if (!partial || body.kodeBarang !== undefined) {
    if (!kodeBarang) return { error: 'kodeBarang wajib diisi.' } as const;
    if (kodeBarang.length > 100) return { error: 'kodeBarang terlalu panjang (maks 100 karakter).' } as const;
  }
  if (!partial || body.namaBarang !== undefined) {
    if (!namaBarang) return { error: 'namaBarang wajib diisi.' } as const;
    if (namaBarang.length > 255) return { error: 'namaBarang terlalu panjang (maks 255 karakter).' } as const;
  }

  const data: Record<string, unknown> = {};
  if (!partial || body.kodeBarang !== undefined) data.kodeBarang = kodeBarang;
  if (!partial || body.namaBarang !== undefined) data.namaBarang = namaBarang;
  if (!partial || body.kategori !== undefined) data.kategori = kategori;
  if (!partial || body.satuan !== undefined) data.satuan = satuan || 'PCS';
  if (!partial || body.stokAwal !== undefined) {
    const stokAwal = normalizeNumber(stokAwalRaw, partial ? NaN : 0);
    if (!Number.isFinite(stokAwal) || stokAwal < 0) return { error: 'stokAwal harus berupa angka >= 0.' } as const;
    data.stokAwal = String(stokAwal);
  }
  if (!partial || body.minStok !== undefined) {
    const minStok = normalizeNumber(minStokRaw, partial ? NaN : 0);
    if (!Number.isFinite(minStok) || minStok < 0) return { error: 'minStok harus berupa angka >= 0.' } as const;
    data.minStok = String(minStok);
  }
  if (!partial || body.hppSatuan !== undefined) {
    const hppSatuan = normalizeNumber(hppSatuanRaw, partial ? NaN : 0);
    if (!Number.isFinite(hppSatuan) || hppSatuan < 0) return { error: 'hppSatuan harus berupa angka >= 0.' } as const;
    data.hppSatuan = String(hppSatuan);
  }
  if (!partial || body.aktif !== undefined) data.aktif = parseBool(aktifRaw, true);

  return { data } as const;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity } = ctx;

    const url = new URL(request.url);
    const q = cleanText(url.searchParams.get('q'));
    const kategori = cleanText(url.searchParams.get('kategori'));
    const aktifParam = cleanText(url.searchParams.get('aktif')).toLowerCase();
    const pageRaw = Math.trunc(Number(url.searchParams.get('page') || 1));
    const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
    const sizeRaw = Math.trunc(Number(url.searchParams.get('pageSize') || 20));
    const pageSize = Number.isFinite(sizeRaw) && sizeRaw > 0 ? Math.min(200, sizeRaw) : 20;

    const conds: any[] = [];
    if (q) {
      const like = `%${q}%`;
      conds.push(or(ilike(masterBarang.kodeBarang, like), ilike(masterBarang.namaBarang, like), ilike(masterBarang.kategori, like)));
    }
    if (kategori) conds.push(ilike(masterBarang.kategori, kategori));
    if (aktifParam === 'true' || aktifParam === '1') conds.push(eq(masterBarang.aktif, true));
    if (aktifParam === 'false' || aktifParam === '0') conds.push(eq(masterBarang.aktif, false));
    const whereClause = conds.length > 0 ? and(...conds) : undefined;

    const [rows, totalRows] = await Promise.all([
      db.select().from(masterBarang)
        .where(whereClause)
        .orderBy(desc(masterBarang.aktif), asc(masterBarang.kodeBarang))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      db.select({ total: sql<number>`count(*)::int` }).from(masterBarang).where(whereClause),
    ]);

    const total = toNum(totalRows[0]?.total);
    return NextResponse.json({
      ok: true,
      entity,
      pagination: { page, pageSize, totalRows: total, totalPages: Math.max(1, Math.ceil(total / pageSize)) },
      rows: rows.map(mapRow),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal memuat master produk.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    if (!canManageUsers(ctx.session.role)) return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat menambah master produk.', 403);
    const { db, entity } = ctx;

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');
    const parsed = validatePayload(body, false);
    if ('error' in parsed) return jsonError(parsed.error || 'Data tidak valid.');

    const kodeBarang = String(parsed.data.kodeBarang);
    const exists = await db.select({ id: masterBarang.id }).from(masterBarang).where(eq(masterBarang.kodeBarang, kodeBarang)).limit(1);
    if (exists[0]) return jsonError(`Kode barang ${kodeBarang} sudah ada.`, 409);

    const inserted = await db.insert(masterBarang).values({
      ...(parsed.data as any),
      updatedAt: new Date(),
    }).returning();
    return NextResponse.json({ ok: true, entity, row: inserted[0] ? mapRow(inserted[0]) : null }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal menambah master produk.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    if (!canManageUsers(ctx.session.role)) return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat mengubah master produk.', 403);
    const { db, entity } = ctx;

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');
    const id = Number(body.id);
    const kodeBarangParam = cleanText(body.kodeBarangOriginal || body.originalKodeBarang || body.kodeBarang);
    const hasId = Number.isFinite(id) && id > 0;
    if (!hasId && !kodeBarangParam) return jsonError('id atau kodeBarang wajib diisi.');

    const existingRows = hasId
      ? await db.select().from(masterBarang).where(eq(masterBarang.id, Math.trunc(id))).limit(1)
      : await db.select().from(masterBarang).where(eq(masterBarang.kodeBarang, kodeBarangParam)).limit(1);
    const existing = existingRows[0];
    if (!existing) return jsonError('Master produk tidak ditemukan.', 404);

    const parsed = validatePayload(body, true);
    if ('error' in parsed) return jsonError(parsed.error || 'Data tidak valid.');
    if (Object.keys(parsed.data).length === 0) return jsonError('Tidak ada perubahan data.');

    // Jangan izinkan ubah kodeBarang lewat endpoint ini agar aman untuk referensi transaksi.
    if (parsed.data.kodeBarang && String(parsed.data.kodeBarang) !== existing.kodeBarang) {
      return jsonError('Kode barang tidak dapat diubah. Buat produk baru jika kode berbeda.');
    }
    delete parsed.data.kodeBarang;

    const updated = await db.update(masterBarang)
      .set({ ...(parsed.data as any), updatedAt: new Date() })
      .where(eq(masterBarang.id, existing.id))
      .returning();
    return NextResponse.json({ ok: true, entity, row: updated[0] ? mapRow(updated[0]) : null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal mengubah master produk.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    if (!canManageUsers(ctx.session.role)) return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat menghapus master produk.', 403);
    const { db, entity } = ctx;

    const url = new URL(request.url);
    const idRaw = url.searchParams.get('id');
    const kodeBarang = cleanText(url.searchParams.get('kodeBarang'));
    const id = Number(idRaw);
    const hasId = Number.isFinite(id) && id > 0;
    if (!hasId && !kodeBarang) return jsonError('id atau kodeBarang wajib diisi.');

    const rows = hasId
      ? await db.select().from(masterBarang).where(eq(masterBarang.id, Math.trunc(id))).limit(1)
      : await db.select().from(masterBarang).where(eq(masterBarang.kodeBarang, kodeBarang)).limit(1);
    const row = rows[0];
    if (!row) return jsonError('Master produk tidak ditemukan.', 404);

    const [inRef, outRef, opRef] = await Promise.all([
      db.select({ id: inboundLog.id }).from(inboundLog).where(eq(inboundLog.kodeBarang, row.kodeBarang)).limit(1),
      db.select({ id: outboundLog.id }).from(outboundLog).where(eq(outboundLog.kodeBarang, row.kodeBarang)).limit(1),
      db.select({ id: stockOpname.id }).from(stockOpname).where(eq(stockOpname.kodeBarang, row.kodeBarang)).limit(1),
    ]);
    if (inRef[0] || outRef[0] || opRef[0]) {
      return jsonError('Produk sudah dipakai di transaksi (inbound/outbound/opname). Nonaktifkan produk saja, tidak bisa dihapus.', 400);
    }

    await db.delete(masterBarang).where(eq(masterBarang.id, row.id));
    return NextResponse.json({ ok: true, entity, deleted: { id: row.id, kodeBarang: row.kodeBarang } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal menghapus master produk.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
