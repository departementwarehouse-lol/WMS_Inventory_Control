import { createCipheriv, createDecipheriv, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const TOKEN_COOKIE = 'g_tokens';
const STATE_COOKIE = 'g_oauth_state';
const RETURN_COOKIE = 'g_oauth_return';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export type GoogleTokenSet = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // epoch ms
  scope?: string;
  tokenType?: string;
};

type CookieOpts = {
  httpOnly: boolean;
  sameSite: 'lax';
  secure: boolean;
  path: string;
  maxAge?: number;
};

function isProd() {
  return process.env.NODE_ENV === 'production';
}

function baseCookieOpts(maxAge?: number): CookieOpts {
  const opts: CookieOpts = {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd(),
    path: '/',
  };
  if (typeof maxAge === 'number') opts.maxAge = maxAge;
  return opts;
}

export function getGoogleTokenCookieName() {
  return TOKEN_COOKIE;
}
export function getGoogleStateCookieName() {
  return STATE_COOKIE;
}
export function getGoogleReturnCookieName() {
  return RETURN_COOKIE;
}

function getSecretMaterial(): string {
  const secret = (process.env.GOOGLE_TOKEN_SECRET || process.env.SESSION_SECRET || '').trim();
  if (!secret) throw new Error('GOOGLE_TOKEN_SECRET/SESSION_SECRET belum dikonfigurasi.');
  return secret;
}

function deriveKey(): Buffer {
  // Derive a 32-byte key with scrypt from configured secret.
  return scryptSync(getSecretMaterial(), 'wms-gsheet-token-v1', 32);
}

function b64urlEncode(buf: Buffer): string {
  return buf.toString('base64url');
}
function b64urlDecode(str: string): Buffer {
  return Buffer.from(str, 'base64url');
}

export function encryptTokenSet(payload: GoogleTokenSet): string {
  const key = deriveKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [b64urlEncode(iv), b64urlEncode(tag), b64urlEncode(ciphertext)].join('.');
}

export function decryptTokenSet(value: string | undefined | null): GoogleTokenSet | null {
  if (!value) return null;
  try {
    const parts = value.split('.');
    if (parts.length !== 3) return null;
    const [ivB64, tagB64, dataB64] = parts;
    const key = deriveKey();
    const iv = b64urlDecode(ivB64);
    const tag = b64urlDecode(tagB64);
    const data = b64urlDecode(dataB64);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const parsed = JSON.parse(plain) as Partial<GoogleTokenSet>;
    if (!parsed || typeof parsed.accessToken !== 'string' || !parsed.accessToken) return null;
    const expiresAt = Number(parsed.expiresAt);
    return {
      accessToken: parsed.accessToken,
      refreshToken: typeof parsed.refreshToken === 'string' && parsed.refreshToken ? parsed.refreshToken : undefined,
      expiresAt: Number.isFinite(expiresAt) ? expiresAt : 0,
      scope: typeof parsed.scope === 'string' ? parsed.scope : undefined,
      tokenType: typeof parsed.tokenType === 'string' ? parsed.tokenType : undefined,
    };
  } catch {
    return null;
  }
}

export function makeState(): string {
  return b64urlEncode(randomBytes(24));
}

export function signState(state: string): string {
  const key = getSecretMaterial();
  return b64urlEncode(createHmac('sha256', key).update(state).digest());
}

export function verifySignedState(state: string | null, signed: string | null): boolean {
  if (!state || !signed) return false;
  try {
    const expected = signState(state);
    const a = Buffer.from(expected);
    const b = Buffer.from(signed);
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function sanitizeReturnTo(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  if (!v.startsWith('/')) return null;
  if (v.startsWith('//')) return null;
  if (v.includes('\\')) return null;
  // allow only safe app paths (keep it simple & safe)
  try {
    const parsed = new URL(v, 'http://local.test');
    if (parsed.origin !== 'http://local.test') return null;
    // Disallow protocol-like tricks
    if (parsed.username || parsed.password) return null;
    return `${parsed.pathname}${parsed.search}`;
  } catch {
    return null;
  }
}

export function getGoogleOAuthConfig(requestUrl?: string): { clientId: string; clientSecret: string; redirectUri: string } {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  let redirectUri = (process.env.GOOGLE_REDIRECT_URI || '').trim();
  if (!redirectUri && requestUrl) {
    try {
      redirectUri = new URL('/api/google/callback', requestUrl).toString();
    } catch {
      redirectUri = '';
    }
  }
  return { clientId, clientSecret, redirectUri };
}

export function isGoogleOAuthConfigured(requestUrl?: string): boolean {
  const { clientId, clientSecret, redirectUri } = getGoogleOAuthConfig(requestUrl);
  return Boolean(clientId && clientSecret && redirectUri);
}

export function buildGoogleAuthUrl(params: { state: string; redirectUri: string; clientId: string }): string {
  const url = new URL(AUTH_URL);
  url.searchParams.set('client_id', params.clientId);
  url.searchParams.set('redirect_uri', params.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', SCOPE);
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', params.state);
  return url.toString();
}

type TokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
};

export async function exchangeCodeForTokens(code: string, redirectUri: string): Promise<GoogleTokenSet> {
  const { clientId, clientSecret } = getGoogleOAuthConfig();
  if (!clientId || !clientSecret) throw new Error('Konfigurasi Google OAuth belum lengkap.');
  const body = new URLSearchParams({
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri,
    grant_type: 'authorization_code',
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !json.access_token) {
    const msg = json.error_description || json.error || 'Gagal menukar kode OAuth.';
    throw new Error(msg);
  }
  const expiresIn = Number(json.expires_in || 3600);
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: Date.now() + Math.max(60, expiresIn - 60) * 1000,
    scope: json.scope,
    tokenType: json.token_type,
  };
}

export async function refreshAccessToken(refreshToken: string): Promise<GoogleTokenSet> {
  const { clientId, clientSecret } = getGoogleOAuthConfig();
  if (!clientId || !clientSecret) throw new Error('Konfigurasi Google OAuth belum lengkap.');
  const body = new URLSearchParams({
    refresh_token: refreshToken,
    client_id: clientId,
    client_secret: clientSecret,
    grant_type: 'refresh_token',
  });
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    cache: 'no-store',
  });
  const json = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || !json.access_token) {
    const msg = json.error_description || json.error || 'Gagal refresh token Google.';
    throw new Error(msg);
  }
  const expiresIn = Number(json.expires_in || 3600);
  return {
    accessToken: json.access_token,
    refreshToken: refreshToken, // keep existing refresh token
    expiresAt: Date.now() + Math.max(60, expiresIn - 60) * 1000,
    scope: json.scope,
    tokenType: json.token_type,
  };
}

export function tokenCookieOptions(): CookieOpts {
  // 30 days; actual access token expires sooner but refresh token may remain valid.
  return baseCookieOpts(60 * 60 * 24 * 30);
}

export function shortLivedCookieOptions(): CookieOpts {
  return baseCookieOpts(10 * 60);
}

export function clearCookieOptions(): CookieOpts {
  return baseCookieOpts(0);
}

export async function getValidGoogleAccessToken(tokenCookieValue: string | undefined | null): Promise<{ tokenSet: GoogleTokenSet; refreshed: boolean } | null> {
  const current = decryptTokenSet(tokenCookieValue);
  if (!current) return null;
  // still valid (with 60s buffer already baked in)
  if (current.accessToken && current.expiresAt > Date.now() + 30_000) {
    return { tokenSet: current, refreshed: false };
  }
  if (!current.refreshToken) return null;
  try {
    const refreshed = await refreshAccessToken(current.refreshToken);
    return { tokenSet: refreshed, refreshed: true };
  } catch {
    return null;
  }
}
