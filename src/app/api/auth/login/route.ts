import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbMaster } from '@/db';
import { users } from '@/db/schema/master';
import {
  getLoginTargetEntityAccessError,
  normalizeLoginTargetEntity,
  sanitizeSessionUser,
  verifyPassword,
} from '@/lib/auth';
import { setSessionCookie } from '@/lib/server-auth';

interface LoginBody {
  username?: unknown;
  password?: unknown;
  targetEntity?: unknown;
}

// Rate limiter ringan in-memory: 8 kegagalan/menit per IP+username -> kunci 5 menit.
const LOGIN_WINDOW_MS = 60_000;
const LOGIN_MAX_FAILURES = 8;
const LOGIN_LOCK_MS = 5 * 60_000;
type LoginAttempt = { failures: number[]; lockedUntil: number };
const loginAttempts = new Map<string, LoginAttempt>();

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]?.trim() || 'unknown';
  return request.headers.get('x-real-ip') || 'unknown';
}
function checkLoginRateLimit(key: string): { blocked: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry) return { blocked: false, retryAfterSec: 0 };
  if (entry.lockedUntil > now) return { blocked: true, retryAfterSec: Math.ceil((entry.lockedUntil - now) / 1000) };
  entry.failures = entry.failures.filter((t) => now - t < LOGIN_WINDOW_MS);
  if (entry.failures.length >= LOGIN_MAX_FAILURES) {
    entry.lockedUntil = now + LOGIN_LOCK_MS;
    loginAttempts.set(key, entry);
    return { blocked: true, retryAfterSec: Math.ceil(LOGIN_LOCK_MS / 1000) };
  }
  loginAttempts.set(key, entry);
  return { blocked: false, retryAfterSec: 0 };
}
function recordLoginFailure(key: string): void {
  const now = Date.now();
  const entry = loginAttempts.get(key) ?? { failures: [], lockedUntil: 0 };
  entry.failures = entry.failures.filter((t) => now - t < LOGIN_WINDOW_MS);
  entry.failures.push(now);
  if (entry.failures.length >= LOGIN_MAX_FAILURES) entry.lockedUntil = now + LOGIN_LOCK_MS;
  loginAttempts.set(key, entry);
  if (loginAttempts.size > 5000) {
    for (const [k, v] of loginAttempts.entries()) {
      if (v.lockedUntil < now && v.failures.every((t) => now - t >= LOGIN_WINDOW_MS)) loginAttempts.delete(k);
    }
  }
}
function resetLoginFailures(key: string): void {
  loginAttempts.delete(key);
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
  const targetEntityRaw = body.targetEntity;
  const targetEntity = targetEntityRaw === undefined || targetEntityRaw === null || targetEntityRaw === ''
    ? null
    : normalizeLoginTargetEntity(targetEntityRaw);

  if (!username || !password) {
    return NextResponse.json(
      { ok: false, error: 'Username dan password wajib diisi.' },
      { status: 400 }
    );
  }

  const rateKey = `${getClientIp(request)}|${username.toLowerCase()}`;
  const rate = checkLoginRateLimit(rateKey);
  if (rate.blocked) {
    return NextResponse.json(
      { ok: false, error: `Terlalu banyak percobaan login. Coba lagi dalam ${rate.retryAfterSec} detik.` },
      { status: 429, headers: { 'Retry-After': String(rate.retryAfterSec) } }
    );
  }

  if (targetEntityRaw !== undefined && targetEntityRaw !== null && targetEntityRaw !== '' && !targetEntity) {
    return NextResponse.json(
      { ok: false, error: 'Target portal login tidak valid.' },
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
      recordLoginFailure(rateKey);
      return NextResponse.json(
        { ok: false, error: 'Username atau password salah.' },
        { status: 401 }
      );
    }

    const passwordOk = await verifyPassword(password, user.passwordHash);
    if (!passwordOk) {
      recordLoginFailure(rateKey);
      return NextResponse.json(
        { ok: false, error: 'Username atau password salah.' },
        { status: 401 }
      );
    }

    resetLoginFailures(rateKey);

    const sessionUser = sanitizeSessionUser({
      id: user.id,
      username: user.username,
      namaLengkap: user.namaLengkap,
      role: user.role,
      warehouseScope: user.warehouseScope,
    });

    if (targetEntity) {
      const accessError = getLoginTargetEntityAccessError(targetEntity, sessionUser);
      if (accessError) {
        return NextResponse.json(
          { ok: false, error: accessError, code: 'PORTAL_ACCESS_DENIED' },
          { status: 403 }
        );
      }
    }

    await setSessionCookie(sessionUser);

    return NextResponse.json({
      ok: true,
      user: sessionUser,
      targetEntity: targetEntity ?? null,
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
