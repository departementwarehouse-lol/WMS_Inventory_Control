import { asc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';

import { dbMaster } from '@/db';
import { users } from '@/db/schema/master';
import { getSessionFromCookies } from '@/lib/server-auth';
import { canManageUsers, validateCreateUserInput, validateUpdateUserInput } from '@/lib/user-admin';

function jsonError(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

async function requireUserManager() {
  const session = await getSessionFromCookies();
  if (!session) {
    return { ok: false as const, response: jsonError('Belum login.', 401) };
  }
  if (!canManageUsers(session.role)) {
    return { ok: false as const, response: jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat mengelola user.', 403) };
  }
  return { ok: true as const, session };
}

function safeUserRow(row: {
  id: number;
  username: string;
  namaLengkap: string;
  role: string;
  warehouseScope: string;
  aktif: boolean;
  createdAt: Date;
}) {
  return {
    id: row.id,
    username: row.username,
    namaLengkap: row.namaLengkap,
    role: row.role,
    warehouseScope: row.warehouseScope,
    aktif: row.aktif,
    createdAt: row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt),
  };
}

export async function GET() {
  try {
    const auth = await requireUserManager();
    if (!auth.ok) return auth.response;

    const rows = await dbMaster
      .select({
        id: users.id,
        username: users.username,
        namaLengkap: users.namaLengkap,
        role: users.role,
        warehouseScope: users.warehouseScope,
        aktif: users.aktif,
        createdAt: users.createdAt,
      })
      .from(users)
      .orderBy(asc(users.namaLengkap), asc(users.username));

    return NextResponse.json({ ok: true, rows: rows.map(safeUserRow) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const isConfigError = message.includes('DATABASE_URL_MASTER') || message.includes('SESSION_SECRET');
    return NextResponse.json(
      { ok: false, error: isConfigError ? 'Konfigurasi server/database belum lengkap.' : 'Gagal memuat daftar user.' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireUserManager();
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const parsed = validateCreateUserInput(body);
    if (!parsed.ok) return jsonError(parsed.error);

    const existing = await dbMaster
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, parsed.data.username))
      .limit(1);
    if (existing[0]) {
      return jsonError('Username sudah digunakan. Gunakan username lain.', 409);
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);

    const inserted = await dbMaster
      .insert(users)
      .values({
        username: parsed.data.username,
        passwordHash,
        namaLengkap: parsed.data.namaLengkap,
        role: parsed.data.role,
        warehouseScope: parsed.data.warehouseScope,
        aktif: parsed.data.aktif,
      })
      .returning({
        id: users.id,
        username: users.username,
        namaLengkap: users.namaLengkap,
        role: users.role,
        warehouseScope: users.warehouseScope,
        aktif: users.aktif,
        createdAt: users.createdAt,
      });

    return NextResponse.json({ ok: true, row: inserted[0] ? safeUserRow(inserted[0]) : null }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const isConfigError = message.includes('DATABASE_URL_MASTER') || message.includes('SESSION_SECRET');
    return NextResponse.json(
      { ok: false, error: isConfigError ? 'Konfigurasi server/database belum lengkap.' : 'Gagal membuat user baru.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await requireUserManager();
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const parsed = validateUpdateUserInput(body, {
      actorUserId: auth.session.id,
      actorRole: auth.session.role,
    });
    if (!parsed.ok) return jsonError(parsed.error);

    const existing = await dbMaster
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, parsed.id))
      .limit(1);
    if (!existing[0]) return jsonError('User tidak ditemukan.', 404);

    const updateData: Partial<typeof users.$inferInsert> = {};
    if (parsed.patch.namaLengkap !== undefined) updateData.namaLengkap = parsed.patch.namaLengkap;
    if (parsed.patch.role !== undefined) updateData.role = parsed.patch.role;
    if (parsed.patch.warehouseScope !== undefined) updateData.warehouseScope = parsed.patch.warehouseScope;
    if (parsed.patch.aktif !== undefined) updateData.aktif = parsed.patch.aktif;
    if (parsed.patch.password !== undefined) {
      updateData.passwordHash = await bcrypt.hash(parsed.patch.password, 10);
    }

    const updated = await dbMaster
      .update(users)
      .set(updateData)
      .where(eq(users.id, parsed.id))
      .returning({
        id: users.id,
        username: users.username,
        namaLengkap: users.namaLengkap,
        role: users.role,
        warehouseScope: users.warehouseScope,
        aktif: users.aktif,
        createdAt: users.createdAt,
      });

    return NextResponse.json({ ok: true, row: updated[0] ? safeUserRow(updated[0]) : null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const isConfigError = message.includes('DATABASE_URL_MASTER') || message.includes('SESSION_SECRET');
    return NextResponse.json(
      { ok: false, error: isConfigError ? 'Konfigurasi server/database belum lengkap.' : 'Gagal memperbarui user.' },
      { status: 500 }
    );
  }
}
