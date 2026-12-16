import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcryptjs';

export const SESSION_COOKIE_NAME = 'wms_session';
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 8; // 8 hours

export type SessionRole = 'SPV' | 'STAFF' | 'VIEWER';
export type WarehouseScope = 'EPIC' | 'GEA' | 'ALL';

export interface SessionUser {
  id: number;
  username: string;
  namaLengkap: string;
  role: SessionRole | string;
  warehouseScope: WarehouseScope | string;
}

export interface SessionPayload extends SessionUser {
  exp: number; // unix seconds
}

export function normalizeWarehouseScope(value: unknown): WarehouseScope {
  const raw = String(value ?? '').trim().toUpperCase();
  if (!raw || raw === 'ALL') return 'ALL';
  if (raw === 'EPIC' || raw === 'CV. EPIC' || raw === 'CV_EPIC' || raw === 'CVEPIC') return 'EPIC';
  if (raw === 'GEA' || raw === 'PT. GEA' || raw === 'PT_GEA' || raw === 'PTGEA') return 'GEA';
  // Unknown non-empty value: fail closed.
  return 'INVALID' as WarehouseScope;
}

export function canAccessEntity(
  user: Pick<SessionUser, 'role' | 'warehouseScope'> | null | undefined,
  entity: 'EPIC' | 'GEA'
): boolean {
  if (!user) return false;
  const scope = normalizeWarehouseScope(user.warehouseScope);
  if (scope === 'ALL') return true;
  if (scope === 'EPIC') return entity === 'EPIC';
  if (scope === 'GEA') return entity === 'GEA';
  return false;
}

export function canAccessOverview(
  user: Pick<SessionUser, 'role' | 'warehouseScope'> | null | undefined
): boolean {
  if (!user) return false;
  return normalizeWarehouseScope(user.warehouseScope) === 'ALL';
}

export type LoginTargetEntity = 'EPIC' | 'GEA' | 'OVERVIEW';

export function normalizeLoginTargetEntity(value: unknown): LoginTargetEntity | null {
  const raw = String(value ?? '').trim().toUpperCase();
  if (raw === 'EPIC' || raw === 'GEA' || raw === 'OVERVIEW') return raw;
  return null;
}

export function getLoginTargetEntityAccessError(
  targetEntity: LoginTargetEntity,
  user: Pick<SessionUser, 'role' | 'warehouseScope'>
): string | null {
  const scope = normalizeWarehouseScope(user.warehouseScope);
  if (targetEntity === 'EPIC') {
    if (scope === 'GEA') return 'Akun ini tidak memiliki akses ke portal CV. EPIC (khusus PT. GEA).';
    return null;
  }
  if (targetEntity === 'GEA') {
    if (scope === 'EPIC') return 'Akun ini tidak memiliki akses ke portal PT. GEA (khusus CV. EPIC).';
    return null;
  }
  // OVERVIEW
  if (scope !== 'ALL') {
    return 'Akun ini tidak memiliki akses ke Executive Overview. Portal ini khusus supervisor/lintas gudang (scope ALL).';
  }
  return null;
}

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error(
      '[auth] Missing required environment variable "SESSION_SECRET". ' +
        'Set it in the deployment environment. Credentials/secrets must never be hardcoded.'
    );
  }
  return secret;
}

function base64UrlEncode(input: string | Buffer): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function signPayload(encodedPayload: string, secret = getSessionSecret()): string {
  return createHmac('sha256', secret).update(encodedPayload).digest('base64url');
}

function safeEqualString(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return timingSafeEqual(aBuf, bBuf);
}

export function createSessionToken(user: SessionUser, secret = getSessionSecret(), nowMs = Date.now()): string {
  const payload: SessionPayload = {
    id: user.id,
    username: user.username,
    namaLengkap: user.namaLengkap,
    role: user.role,
    warehouseScope: normalizeWarehouseScope(user.warehouseScope),
    exp: Math.floor(nowMs / 1000) + SESSION_MAX_AGE_SECONDS,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = signPayload(encodedPayload, secret);
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string | undefined | null, secret = getSessionSecret(), nowMs = Date.now()): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSignature] = parts;
  if (!encodedPayload || !providedSignature) return null;

  const expectedSignature = signPayload(encodedPayload, secret);
  if (!safeEqualString(providedSignature, expectedSignature)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(base64UrlDecode(encodedPayload));
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const payload = parsed as Record<string, unknown>;
  const id = typeof payload.id === 'number' ? payload.id : Number(payload.id);
  const username = typeof payload.username === 'string' ? payload.username : '';
  const namaLengkap = typeof payload.namaLengkap === 'string' ? payload.namaLengkap : '';
  const role = typeof payload.role === 'string' ? payload.role : '';
  const warehouseScope = normalizeWarehouseScope(payload.warehouseScope);
  const exp = typeof payload.exp === 'number' ? payload.exp : Number(payload.exp);

  if (!Number.isFinite(id) || !username || !Number.isFinite(exp)) return null;
  if (exp <= Math.floor(nowMs / 1000)) return null;

  return { id, username, namaLengkap, role, warehouseScope, exp };
}

export function getSessionCookieOptions() {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_MAX_AGE_SECONDS,
  };
}

export function hashSha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

export function isBcryptHash(hash: string): boolean {
  return /^\$2[aby]\$\d{2}\$/.test(hash);
}

export function isSha256HexHash(hash: string): boolean {
  return /^[a-f0-9]{64}$/i.test(hash);
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!password || !storedHash) return false;
  const hash = storedHash.trim();

  if (isBcryptHash(hash)) {
    return bcrypt.compare(password, hash);
  }

  if (isSha256HexHash(hash)) {
    const computed = hashSha256Hex(password);
    // Compare as hex strings in constant time.
    return safeEqualString(computed.toLowerCase(), hash.toLowerCase());
  }

  // Fallback: try bcrypt for unknown formats (safe default for future hashes).
  try {
    return await bcrypt.compare(password, hash);
  } catch {
    return false;
  }
}

export function sanitizeSessionUser(user: SessionUser): SessionUser {
  return {
    id: user.id,
    username: user.username,
    namaLengkap: user.namaLengkap,
    role: user.role,
    warehouseScope: normalizeWarehouseScope(user.warehouseScope),
  };
}
