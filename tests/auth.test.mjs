import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';

import {
  SESSION_MAX_AGE_SECONDS,
  canAccessEntity,
  canAccessOverview,
  createSessionToken,
  getLoginTargetEntityAccessError,
  getSessionCookieOptions,
  hashSha256Hex,
  isBcryptHash,
  isSha256HexHash,
  normalizeLoginTargetEntity,
  normalizeWarehouseScope,
  sanitizeSessionUser,
  verifyPassword,
  verifySessionToken,
} from '../src/lib/auth.ts';

const TEST_SECRET = 'test-session-secret-epic-gea-1234567890';

test('createSessionToken + verifySessionToken round trip returns session payload', () => {
  const user = { id: 7, username: 'spv', namaLengkap: 'SPV EPIC', role: 'SPV', warehouseScope: 'ALL' };
  const token = createSessionToken(user, TEST_SECRET, 1_700_000_000_000);
  const payload = verifySessionToken(token, TEST_SECRET, 1_700_000_000_000 + 1000);

  assert.ok(payload);
  assert.equal(payload.id, 7);
  assert.equal(payload.username, 'spv');
  assert.equal(payload.namaLengkap, 'SPV EPIC');
  assert.equal(payload.role, 'SPV');
  assert.equal(payload.warehouseScope, 'ALL');
  assert.equal(payload.exp, Math.floor(1_700_000_000_000 / 1000) + SESSION_MAX_AGE_SECONDS);
});

test('verifySessionToken defaults missing warehouseScope to ALL for backward compatibility', () => {
  const user = { id: 8, username: 'legacy', namaLengkap: 'Legacy User', role: 'STAFF' };
  const token = createSessionToken(user, TEST_SECRET, 1_700_000_000_000);
  const payload = verifySessionToken(token, TEST_SECRET, 1_700_000_000_000 + 1000);
  assert.ok(payload);
  assert.equal(payload.warehouseScope, 'ALL');
});

test('verifySessionToken rejects tampered signature and malformed token', () => {
  const user = { id: 1, username: 'staff', namaLengkap: 'Staff', role: 'STAFF' };
  const token = createSessionToken(user, TEST_SECRET, 1_700_000_000_000);
  const [payload, sig] = token.split('.');
  const tampered = `${payload}.${sig.slice(0, -2)}AA`;

  assert.equal(verifySessionToken(tampered, TEST_SECRET, 1_700_000_000_000), null);
  assert.equal(verifySessionToken('not-a-token', TEST_SECRET, 1_700_000_000_000), null);
  assert.equal(verifySessionToken('', TEST_SECRET, 1_700_000_000_000), null);
  assert.equal(verifySessionToken(null, TEST_SECRET, 1_700_000_000_000), null);
});

test('verifySessionToken rejects expired token', () => {
  const user = { id: 2, username: 'viewer', namaLengkap: 'Viewer', role: 'VIEWER' };
  const token = createSessionToken(user, TEST_SECRET, 1_700_000_000_000);
  const expiredAt = 1_700_000_000_000 + (SESSION_MAX_AGE_SECONDS + 1) * 1000;
  assert.equal(verifySessionToken(token, TEST_SECRET, expiredAt), null);
});

test('verifySessionToken uses SESSION_SECRET env when secret arg is omitted', () => {
  const prev = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = TEST_SECRET;
  try {
    const token = createSessionToken({ id: 3, username: 'epic', namaLengkap: 'EPIC', role: 'STAFF' });
    const payload = verifySessionToken(token);
    assert.ok(payload);
    assert.equal(payload.username, 'epic');
  } finally {
    if (prev === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prev;
  }
});

test('verifyPassword supports bcrypt hashes ($2a$/$2b$)', async () => {
  const password = 'PasswordKuat123!';
  const hash = await bcrypt.hash(password, 10);
  assert.equal(isBcryptHash(hash), true);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword('salah', hash), false);
});

test('verifyPassword supports legacy SHA-256 hex hashes from migration', async () => {
  const password = 'legacy-pass-001';
  const hash = hashSha256Hex(password);
  assert.equal(hash.length, 64);
  assert.equal(isSha256HexHash(hash), true);
  assert.equal(await verifyPassword(password, hash), true);
  assert.equal(await verifyPassword('password-lain', hash), false);
});

test('verifyPassword rejects empty/unknown invalid values safely', async () => {
  assert.equal(await verifyPassword('', hashSha256Hex('x')), false);
  assert.equal(await verifyPassword('x', ''), false);
  assert.equal(await verifyPassword('x', 'not-a-valid-hash'), false);
});

test('cookie options and sanitizeSessionUser are safe', () => {
  const opts = getSessionCookieOptions();
  assert.equal(opts.httpOnly, true);
  assert.equal(opts.sameSite, 'lax');
  assert.equal(opts.path, '/');
  assert.equal(opts.maxAge, SESSION_MAX_AGE_SECONDS);

  const sanitized = sanitizeSessionUser({
    id: 9,
    username: 'gea',
    namaLengkap: 'PT GEA User',
    role: 'SPV',
    warehouseScope: 'GEA',
  });
  assert.deepEqual(sanitized, { id: 9, username: 'gea', namaLengkap: 'PT GEA User', role: 'SPV', warehouseScope: 'GEA' });
});

test('normalizeWarehouseScope normalizes valid values, aliases, and fails closed for unknown non-empty values', () => {
  assert.equal(normalizeWarehouseScope('EPIC'), 'EPIC');
  assert.equal(normalizeWarehouseScope('gea'), 'GEA');
  assert.equal(normalizeWarehouseScope('ALL'), 'ALL');
  assert.equal(normalizeWarehouseScope(''), 'ALL');
  assert.equal(normalizeWarehouseScope(undefined), 'ALL');
  assert.equal(normalizeWarehouseScope(null), 'ALL');
  assert.equal(normalizeWarehouseScope('CV. EPIC'), 'EPIC');
  assert.equal(normalizeWarehouseScope('PT. GEA'), 'GEA');
  assert.equal(normalizeWarehouseScope('CV_EPIC'), 'EPIC');
  assert.equal(normalizeWarehouseScope('PT_GEA'), 'GEA');
  // Unknown non-empty values must NOT default to ALL (fail closed).
  assert.notEqual(normalizeWarehouseScope('random'), 'ALL');
  assert.notEqual(normalizeWarehouseScope('random'), 'EPIC');
  assert.notEqual(normalizeWarehouseScope('random'), 'GEA');
});

test('canAccessEntity enforces warehouse scope (EPIC/GEA/ALL)', () => {
  const allUser = { role: 'SPV', warehouseScope: 'ALL' };
  const epicUser = { role: 'STAFF', warehouseScope: 'EPIC' };
  const geaUser = { role: 'STAFF', warehouseScope: 'GEA' };

  assert.equal(canAccessEntity(allUser, 'EPIC'), true);
  assert.equal(canAccessEntity(allUser, 'GEA'), true);

  assert.equal(canAccessEntity(epicUser, 'EPIC'), true);
  assert.equal(canAccessEntity(epicUser, 'GEA'), false);

  assert.equal(canAccessEntity(geaUser, 'GEA'), true);
  assert.equal(canAccessEntity(geaUser, 'EPIC'), false);

  // Missing scope defaults to ALL (backward compatibility for legacy users).
  assert.equal(canAccessEntity({ role: 'STAFF', warehouseScope: undefined }, 'EPIC'), true);
  assert.equal(canAccessEntity({ role: 'STAFF', warehouseScope: '' }, 'GEA'), true);
  // Unknown non-empty scope fails closed.
  assert.equal(canAccessEntity({ role: 'STAFF', warehouseScope: 'UNKNOWN' }, 'GEA'), false);
  assert.equal(canAccessEntity({ role: 'STAFF', warehouseScope: 'UNKNOWN' }, 'EPIC'), false);
  assert.equal(canAccessEntity(null, 'EPIC'), false);
});

test('GEA-scoped user is strictly blocked from EPIC (page/api/login guard case)', () => {
  const geaOnly = { role: 'STAFF', warehouseScope: 'GEA' };
  assert.equal(canAccessEntity(geaOnly, 'EPIC'), false);
  assert.equal(canAccessEntity(geaOnly, 'GEA'), true);
  assert.notEqual(getLoginTargetEntityAccessError('EPIC', geaOnly), null);
  assert.equal(getLoginTargetEntityAccessError('GEA', geaOnly), null);
});

test('canAccessOverview only allows ALL scope', () => {
  assert.equal(canAccessOverview({ role: 'SPV', warehouseScope: 'ALL' }), true);
  assert.equal(canAccessOverview({ role: 'STAFF', warehouseScope: 'EPIC' }), false);
  assert.equal(canAccessOverview({ role: 'STAFF', warehouseScope: 'GEA' }), false);
  assert.equal(canAccessOverview({ role: 'STAFF', warehouseScope: undefined }), true); // legacy default ALL
});

test('normalizeLoginTargetEntity accepts EPIC/GEA/OVERVIEW and rejects invalid values', () => {
  assert.equal(normalizeLoginTargetEntity('EPIC'), 'EPIC');
  assert.equal(normalizeLoginTargetEntity('gea'), 'GEA');
  assert.equal(normalizeLoginTargetEntity('overview'), 'OVERVIEW');
  assert.equal(normalizeLoginTargetEntity('  EPIC  '), 'EPIC');
  assert.equal(normalizeLoginTargetEntity(''), null);
  assert.equal(normalizeLoginTargetEntity(null), null);
  assert.equal(normalizeLoginTargetEntity('ALL'), null);
  assert.equal(normalizeLoginTargetEntity('random'), null);
});

test('getLoginTargetEntityAccessError enforces target portal scope at login gate', () => {
  const epicUser = { role: 'STAFF', warehouseScope: 'EPIC' };
  const geaUser = { role: 'STAFF', warehouseScope: 'GEA' };
  const allUser = { role: 'SPV', warehouseScope: 'ALL' };

  // EPIC portal
  assert.equal(getLoginTargetEntityAccessError('EPIC', epicUser), null);
  assert.equal(getLoginTargetEntityAccessError('EPIC', allUser), null);
  assert.match(getLoginTargetEntityAccessError('EPIC', geaUser) || '', /tidak memiliki akses ke portal CV\. EPIC/i);

  // GEA portal
  assert.equal(getLoginTargetEntityAccessError('GEA', geaUser), null);
  assert.equal(getLoginTargetEntityAccessError('GEA', allUser), null);
  assert.match(getLoginTargetEntityAccessError('GEA', epicUser) || '', /tidak memiliki akses ke portal PT\. GEA/i);

  // OVERVIEW portal
  assert.equal(getLoginTargetEntityAccessError('OVERVIEW', allUser), null);
  assert.match(getLoginTargetEntityAccessError('OVERVIEW', epicUser) || '', /Executive Overview/i);
  assert.match(getLoginTargetEntityAccessError('OVERVIEW', geaUser) || '', /khusus supervisor\/lintas gudang \(scope ALL\)/i);
});
