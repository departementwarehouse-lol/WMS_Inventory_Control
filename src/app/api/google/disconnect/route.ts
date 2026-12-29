import { NextResponse } from 'next/server';

import { clearCookieOptions, getGoogleTokenCookieName } from '@/lib/google-oauth';
import { getSessionFromCookies } from '@/lib/server-auth';

export async function POST() {
  const session = await getSessionFromCookies();
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Belum login.' }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(getGoogleTokenCookieName(), '', clearCookieOptions());
  return res;
}
