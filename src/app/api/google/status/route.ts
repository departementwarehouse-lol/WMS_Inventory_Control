import { NextResponse } from 'next/server';

import { decryptTokenSet, getGoogleTokenCookieName, isGoogleOAuthConfigured } from '@/lib/google-oauth';
import { getSessionFromCookies } from '@/lib/server-auth';

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie') || '';
  for (const part of header.split(/;\s*/)) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k !== name) continue;
    return decodeURIComponent(part.slice(idx + 1));
  }
  return null;
}

export async function GET(request: Request) {
  const session = await getSessionFromCookies();
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Belum login.' }, { status: 401 });
  }
  const configured = isGoogleOAuthConfigured(request.url);
  const raw = readCookie(request, getGoogleTokenCookieName());
  const token = decryptTokenSet(raw);
  const connected = Boolean(token && (token.refreshToken || token.expiresAt > Date.now()));
  return NextResponse.json({ ok: true, connected, configured });
}
