import { and, asc, eq, ilike, or, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { inboundLog, pengajuanOrder, suppliers } from '@/db/schema/warehouse';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function isViewer(role: unknown): boolean {
  return String(role ?? '').trim().toUpperCase() === 'VIEWER';
}

function str(v: unknown): string {
  return String(v ?? '').trim();
}

function nullableStr(v: unknown): string | null {
  const s = str(v);
  return s ? s : null;
}

async function generateKodeSupplier(db: any): Promise<string> {
  const rows = await db.select({ c: sql<number>`count(*)::int` }).from(suppliers);
  let seq = Number((rows as any)?.[0]?.c || 0) + 1;
  for (let i = 0; i < 50; i++) {
    const code = `SUP-${String(seq + i).padStart(3, '0')}`;
    const exists = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.kodeSupplier, code)).limit(1);
    if (!exists[0]) return code;
  }
  return `SUP-${Date.now()}`;
}

export async function GET(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity } = ctx;

    const url = new URL(request.url);
    const q = str(url.searchParams.get('q'));
    const like = `%${q}%`;
    const whereClause = q
      ? or(ilike(suppliers.namaSupplier, like), ilike(suppliers.kodeSupplier, like), ilike(suppliers.picVendor, like))
      : undefined;

    const rows = await db.select().from(suppliers).where(whereClause).orderBy(asc(suppliers.namaSupplier));
    return NextResponse.json({ ok: true, entity, rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[suppliers] GET failed:', error);
    return NextResponse.json({ ok: false, error: 'Gagal memuat master supplier.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (isViewer(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat menambah supplier.', 403);

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const namaSupplier = str(body.namaSupplier);
    if (!namaSupplier) return jsonError('namaSupplier wajib diisi.');

    const kodeSupplier = str(body.kodeSupplier) || await generateKodeSupplier(db);

    const inserted = await db.insert(suppliers).values({
      kodeSupplier,
      namaSupplier,
      picVendor: nullableStr(body.picVendor),
      jabatanAtauUsaha: nullableStr(body.jabatanAtauUsaha),
      noTelp: nullableStr(body.noTelp),
      alamat: nullableStr(body.alamat),
      catatan: nullableStr(body.catatan),
    }).returning();

    return NextResponse.json({ ok: true, entity, row: inserted[0] ?? null }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    if (/duplicate|unique/i.test(message)) return jsonError('Kode supplier sudah dipakai.', 409);
    console.error('[suppliers] POST failed:', error);
    return NextResponse.json({ ok: false, error: 'Gagal menyimpan supplier.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (isViewer(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat mengubah supplier.', 403);

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const id = Number(body.id);
    if (!Number.isFinite(id)) return jsonError('id wajib diisi.');

    const existingRows = await db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1);
    if (!existingRows[0]) return jsonError('Supplier tidak ditemukan.', 404);

    if (body.namaSupplier !== undefined && !str(body.namaSupplier)) return jsonError('namaSupplier tidak boleh kosong.');

    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (body.kodeSupplier !== undefined && str(body.kodeSupplier)) patch.kodeSupplier = str(body.kodeSupplier);
    if (body.namaSupplier !== undefined) patch.namaSupplier = str(body.namaSupplier);
    if (body.picVendor !== undefined) patch.picVendor = nullableStr(body.picVendor);
    if (body.jabatanAtauUsaha !== undefined) patch.jabatanAtauUsaha = nullableStr(body.jabatanAtauUsaha);
    if (body.noTelp !== undefined) patch.noTelp = nullableStr(body.noTelp);
    if (body.alamat !== undefined) patch.alamat = nullableStr(body.alamat);
    if (body.catatan !== undefined) patch.catatan = nullableStr(body.catatan);

    const updated = await db.update(suppliers).set(patch).where(eq(suppliers.id, id)).returning();
    return NextResponse.json({ ok: true, entity, row: updated[0] ?? null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    if (/duplicate|unique/i.test(message)) return jsonError('Kode supplier sudah dipakai.', 409);
    console.error('[suppliers] PATCH failed:', error);
    return NextResponse.json({ ok: false, error: 'Gagal memperbarui supplier.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (isViewer(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat menghapus supplier.', 403);

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const id = Number(body?.id);
    if (!Number.isFinite(id)) return jsonError('id wajib diisi.');

    const existingRows = await db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1);
    const existing = existingRows[0];
    if (!existing) return jsonError('Supplier tidak ditemukan.', 404);

    const [poUsed, inboundUsed] = await Promise.all([
      db.select({ id: pengajuanOrder.id }).from(pengajuanOrder).where(eq(pengajuanOrder.supplier, existing.namaSupplier)).limit(1),
      db.select({ id: inboundLog.id }).from(inboundLog).where(eq(inboundLog.supplier, existing.namaSupplier)).limit(1),
    ]);
    if (poUsed[0] || inboundUsed[0]) {
      return jsonError('Supplier masih dipakai pada pengajuan order / inbound. Ubah nama referensi terlebih dahulu.', 409);
    }

    await db.delete(suppliers).where(and(eq(suppliers.id, id)));
    return NextResponse.json({ ok: true, entity, deletedId: id });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[suppliers] DELETE failed:', error);
    return NextResponse.json({ ok: false, error: 'Gagal menghapus supplier.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
