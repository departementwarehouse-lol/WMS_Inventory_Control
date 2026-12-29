import { NextResponse } from 'next/server';

import {
  buildGoogleAuthUrl,
  getGoogleOAuthConfig,
  getGoogleReturnCookieName,
  getGoogleStateCookieName,
  isGoogleOAuthConfigured,
  makeState,
  sanitizeReturnTo,
  shortLivedCookieOptions,
  signState,
} from '@/lib/google-oauth';
import { getSessionFromCookies } from '@/lib/server-auth';

export async function GET(request: Request) {
  const session = await getSessionFromCookies();
  const url = new URL(request.url);
  const returnTo = sanitizeReturnTo(url.searchParams.get('returnTo')) || '/';

  if (!session) {
    const login = new URL('/login', url.origin);
    login.searchParams.set('next', returnTo);
    return NextResponse.redirect(login);
  }

  if (!isGoogleOAuthConfigured(request.url)) {
    const back = new URL(returnTo, url.origin);
    back.searchParams.set('gsheet', 'not_configured');
    return NextResponse.redirect(back);
  }

  const { clientId, redirectUri } = getGoogleOAuthConfig(request.url);
  const state = makeState();
  const signed = signState(state);
  const authUrl = buildGoogleAuthUrl({ state, redirectUri, clientId });

  const res = NextResponse.redirect(authUrl);
  const opts = shortLivedCookieOptions();
  res.cookies.set(getGoogleStateCookieName(), `${state}.${signed}`, opts);
  res.cookies.set(getGoogleReturnCookieName(), returnTo, opts);
  return res;
}
