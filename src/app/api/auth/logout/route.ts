import { NextResponse } from 'next/server';

import { clearSessionCookie } from '@/lib/server-auth';
import { clearCookieOptions, getGoogleReturnCookieName, getGoogleStateCookieName, getGoogleTokenCookieName } from '@/lib/google-oauth';

export async function POST() {
  try {
    await clearSessionCookie();
    const res = NextResponse.json({ ok: true });
    const clear = clearCookieOptions();
    res.cookies.set(getGoogleTokenCookieName(), '', clear);
    res.cookies.set(getGoogleStateCookieName(), '', clear);
    res.cookies.set(getGoogleReturnCookieName(), '', clear);
    return res;
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Gagal logout.' },
      { status: 500 }
    );
  }
}
