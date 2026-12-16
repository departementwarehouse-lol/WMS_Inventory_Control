import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbMaster } from '@/db';
import { users } from '@/db/schema/master';
import { sanitizeSessionUser, verifyPassword } from '@/lib/auth';
import { setSessionCookie } from '@/lib/server-auth';

interface LoginBody {
  username?: unknown;
  password?: unknown;
}

export async function POST(request: Request) {
  let body: LoginBody;
  try {
    body = (await request.json()) as LoginBody;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Body JSON tidak valid.' },
      { status: 400 }
    );
  }

  const username = typeof body.username === 'string' ? body.username.trim() : '';
  const password = typeof body.password === 'string' ? body.password : '';

  if (!username || !password) {
    return NextResponse.json(
      { ok: false, error: 'Username dan password wajib diisi.' },
      { status: 400 }
    );
  }

  try {
    const rows = await dbMaster
      .select({
        id: users.id,
        username: users.username,
        passwordHash: users.passwordHash,
        namaLengkap: users.namaLengkap,
        role: users.role,
        warehouseScope: users.warehouseScope,
        aktif: users.aktif,
      })
      .from(users)
      .where(and(eq(users.username, username), eq(users.aktif, true)))
      .limit(1);

    const user = rows[0];
    if (!user) {
      return NextResponse.json(
        { ok: false, error: 'Username atau password salah.' },
        { status: 401 }
      );
    }

    const passwordOk = await verifyPassword(password, user.passwordHash);
    if (!passwordOk) {
      return NextResponse.json(
        { ok: false, error: 'Username atau password salah.' },
        { status: 401 }
      );
    }

    const sessionUser = sanitizeSessionUser({
      id: user.id,
      username: user.username,
      namaLengkap: user.namaLengkap,
      role: user.role,
      warehouseScope: user.warehouseScope,
    });

    await setSessionCookie(sessionUser);

    return NextResponse.json({
      ok: true,
      user: sessionUser,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const isConfigError = message.includes('SESSION_SECRET') || message.includes('DATABASE_URL_MASTER');
    return NextResponse.json(
      {
        ok: false,
        error: isConfigError
          ? 'Konfigurasi server belum lengkap. Hubungi admin.'
          : 'Terjadi kesalahan saat login. Coba lagi.',
      },
      { status: 500 }
    );
  }
}
