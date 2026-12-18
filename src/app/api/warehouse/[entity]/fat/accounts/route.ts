import { and, asc, eq, ilike, ne, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatAccounts } from '@/db/schema/warehouse';
import { canAccessFat } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

const CATEGORIES = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'COGS', 'EXPENSE'];
const NORMAL_BALANCES = ['DEBIT', 'CREDIT'];

function normalizeCategory(v: unknown): string | null {
  const s = String(v ?? '').trim().toUpperCase();
  return CATEGORIES.includes(s) ? s : null;
}
function normalizeNormalBalance(v: unknown): string | null {
  const s = String(v ?? '').trim().toUpperCase();
  return NORMAL_BALANCES.includes(s) ? s : null;
}

export async function GET(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim();
    const active = (url.searchParams.get('active') || '').trim().toLowerCase();

    const conditions = [] as any[];
    if (q) {
      const like = `%${q}%`;
      conditions.push(or(ilike(fatAccounts.code, like), ilike(fatAccounts.name, like)));
    }
    if (active === 'true') conditions.push(eq(fatAccounts.isActive, true));
    if (active === 'false') conditions.push(eq(fatAccounts.isActive, false));

    const rows = await db
      .select()
      .from(fatAccounts)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(asc(fatAccounts.code));

    return NextResponse.json({ ok: true, entity, rows });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal memuat daftar akun.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const code = String(body.code ?? '').trim();
    const name = String(body.name ?? '').trim();
    const category = normalizeCategory(body.category);
    const normalBalance = normalizeNormalBalance(body.normalBalance);
    const parentCode = String(body.parentCode ?? '').trim() || null;
    const isActive = body.isActive === undefined ? true : Boolean(body.isActive);

    if (!code) return jsonError('code wajib diisi.');
    if (!name) return jsonError('name wajib diisi.');
    if (!category) return jsonError('category tidak valid. Gunakan ASSET, LIABILITY, EQUITY, REVENUE, COGS, atau EXPENSE.');
    if (!normalBalance) return jsonError('normalBalance tidak valid. Gunakan DEBIT atau CREDIT.');

    const dup = await db.select({ id: fatAccounts.id }).from(fatAccounts).where(eq(fatAccounts.code, code)).limit(1);
    if (dup[0]) return jsonError(`Kode akun ${code} sudah ada.`, 409);

    const inserted = await db.insert(fatAccounts).values({ code, name, category, parentCode, normalBalance, isActive }).returning();
    return NextResponse.json({ ok: true, entity, row: inserted[0] ?? null }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal menyimpan akun.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');
    const id = Number(body.id);
    if (!Number.isFinite(id)) return jsonError('id wajib diisi.');

    const updates: Record<string, unknown> = {};
    if (body.code !== undefined) {
      const code = String(body.code ?? '').trim();
      if (!code) return jsonError('code tidak boleh kosong.');
      const dup = await db.select({ id: fatAccounts.id }).from(fatAccounts).where(and(eq(fatAccounts.code, code), ne(fatAccounts.id, id))).limit(1);
      if (dup[0]) return jsonError(`Kode akun ${code} sudah dipakai.`, 409);
      updates.code = code;
    }
    if (body.name !== undefined) {
      const name = String(body.name ?? '').trim();
      if (!name) return jsonError('name tidak boleh kosong.');
      updates.name = name;
    }
    if (body.category !== undefined) {
      const category = normalizeCategory(body.category);
      if (!category) return jsonError('category tidak valid.');
      updates.category = category;
    }
    if (body.normalBalance !== undefined) {
      const normalBalance = normalizeNormalBalance(body.normalBalance);
      if (!normalBalance) return jsonError('normalBalance tidak valid.');
      updates.normalBalance = normalBalance;
    }
    if (body.parentCode !== undefined) updates.parentCode = String(body.parentCode ?? '').trim() || null;
    if (body.isActive !== undefined) updates.isActive = Boolean(body.isActive);

    if (Object.keys(updates).length === 0) return jsonError('Tidak ada perubahan.');

    const updated = await db.update(fatAccounts).set(updates).where(eq(fatAccounts.id, id)).returning();
    if (!updated[0]) return jsonError('Akun tidak ditemukan.', 404);
    return NextResponse.json({ ok: true, entity, row: updated[0] });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal memperbarui akun.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
