import { NextResponse } from 'next/server';

import {
  clearCookieOptions,
  encryptTokenSet,
  exchangeCodeForTokens,
  getGoogleOAuthConfig,
  getGoogleReturnCookieName,
  getGoogleStateCookieName,
  getGoogleTokenCookieName,
  sanitizeReturnTo,
  tokenCookieOptions,
  verifySignedState,
} from '@/lib/google-oauth';
import { getSessionFromCookies } from '@/lib/server-auth';

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie') || '';
  const parts = header.split(/;\s*/);
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k !== name) continue;
    return decodeURIComponent(part.slice(idx + 1));
  }
  return null;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawState = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  const oauthErr = url.searchParams.get('error');
  const returnTo = sanitizeReturnTo(readCookie(request, getGoogleReturnCookieName())) || '/';

  const redirectWith = (status: string) => {
    const dest = new URL(returnTo, url.origin);
    dest.searchParams.set('gsheet', status);
    const res = NextResponse.redirect(dest);
    const clear = clearCookieOptions();
    res.cookies.set(getGoogleStateCookieName(), '', clear);
    res.cookies.set(getGoogleReturnCookieName(), '', clear);
    return res;
  };

  const session = await getSessionFromCookies();
  if (!session) {
    const login = new URL('/login', url.origin);
    login.searchParams.set('next', returnTo);
    return NextResponse.redirect(login);
  }

  if (oauthErr) {
    return redirectWith('cancelled');
  }

  const stateCookie = readCookie(request, getGoogleStateCookieName());
  const [stateValue, stateSig] = (stateCookie || '').split('.');
  if (!rawState || !verifySignedState(stateValue || null, stateSig || null) || rawState !== stateValue) {
    return redirectWith('invalid_state');
  }

  if (!code) {
    return redirectWith('missing_code');
  }

  try {
    const { redirectUri } = getGoogleOAuthConfig(request.url);
    const tokenSet = await exchangeCodeForTokens(code, redirectUri);
    const encrypted = encryptTokenSet(tokenSet);
    const dest = new URL(returnTo, url.origin);
    dest.searchParams.set('gsheet', 'connected');
    const res = NextResponse.redirect(dest);
    const clear = clearCookieOptions();
    res.cookies.set(getGoogleStateCookieName(), '', clear);
    res.cookies.set(getGoogleReturnCookieName(), '', clear);
    res.cookies.set(getGoogleTokenCookieName(), encrypted, tokenCookieOptions());
    return res;
  } catch {
    return redirectWith('error');
  }
}
