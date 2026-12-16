import { cookies } from 'next/headers';
import { eq } from 'drizzle-orm';

import { dbMaster } from '@/db';
import { users } from '@/db/schema/master';
import {
  SESSION_COOKIE_NAME,
  getSessionCookieOptions,
  normalizeWarehouseScope,
  verifySessionToken,
  type SessionPayload,
  type SessionUser,
  createSessionToken,
} from './auth';

/**
 * Reads and verifies the session cookie, then synchronizes role/warehouseScope/aktif
 * from DB_MASTER.users so scope/status changes apply in real time (fail-closed).
 */
export async function getSessionFromCookies(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  const payload = verifySessionToken(token);
  if (!payload) return null;

  try {
    const rows = await dbMaster
      .select({
        id: users.id,
        username: users.username,
        namaLengkap: users.namaLengkap,
        role: users.role,
        warehouseScope: users.warehouseScope,
        aktif: users.aktif,
      })
      .from(users)
      .where(eq(users.id, payload.id))
      .limit(1);

    const dbUser = rows[0];
    if (!dbUser || !dbUser.aktif) return null;

    // Keep token identity but enforce latest access control fields from DB.
    return {
      ...payload,
      username: dbUser.username,
      namaLengkap: dbUser.namaLengkap,
      role: dbUser.role,
      warehouseScope: normalizeWarehouseScope(dbUser.warehouseScope),
    };
  } catch {
    // Fail closed: if we cannot verify live user state, do not trust the cookie.
    return null;
  }
}

export async function getVerifiedSessionFromCookies(): Promise<SessionPayload | null> {
  return getSessionFromCookies();
}

export async function setSessionCookie(user: SessionUser): Promise<void> {
  const token = createSessionToken(user);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, getSessionCookieOptions());
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, '', {
    ...getSessionCookieOptions(),
    maxAge: 0,
  });
}

export { SESSION_COOKIE_NAME };
