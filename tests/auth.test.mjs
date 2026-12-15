import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';

import {
  SESSION_MAX_AGE_SECONDS,
  createSessionToken,
  getSessionCookieOptions,
  hashSha256Hex,
  isBcryptHash,
  isSha256HexHash,
  sanitizeSessionUser,
  verifyPassword,
  verifySessionToken,
} from '../src/lib/auth.ts';

const TEST_SECRET = 'test-session-secret-epic-gea-1234567890';

test('createSessionToken + verifySessionToken round trip returns session payload', () => {
  const user = { id: 7, username: 'spv', namaLengkap: 'SPV EPIC', role: 'SPV' };
  const token = createSessionToken(user, TEST_SECRET, 1_700_000_000_000);
  const payload = verifySessionToken(token, TEST_SECRET, 1_700_000_000_000 + 1000);

  assert.ok(payload);
  assert.equal(payload.id, 7);
  assert.equal(payload.username, 'spv');
  assert.equal(payload.namaLengkap, 'SPV EPIC');
  assert.equal(payload.role, 'SPV');
  assert.equal(payload.exp, Math.floor(1_700_000_000_000 / 1000) + SESSION_MAX_AGE_SECONDS);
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
  });
  assert.deepEqual(sanitized, { id: 9, username: 'gea', namaLengkap: 'PT GEA User', role: 'SPV' });
});
