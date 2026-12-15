import test from 'node:test';
import assert from 'node:assert/strict';

import {
  WITA_TIME_ZONE,
  WITA_UTC_OFFSET_HOURS,
  normalizeDateToWitaIso,
  normalizeInteger,
  normalizeNumber,
} from '../src/lib/normalize.ts';

test('WITA constants are correct (Asia/Makassar, UTC+8)', () => {
  assert.equal(WITA_TIME_ZONE, 'Asia/Makassar');
  assert.equal(WITA_UTC_OFFSET_HOURS, 8);
});

test('normalizeDateToWitaIso preserves plain YYYY-MM-DD business dates', () => {
  assert.equal(normalizeDateToWitaIso('2026-03-15'), '2026-03-15');
  assert.equal(normalizeDateToWitaIso('2026-03-15T10:20:30'), '2026-03-15');
});

test('normalizeDateToWitaIso converts UTC timestamps to WITA calendar date', () => {
  // 2026-03-14 16:30:00Z is 2026-03-15 00:30:00 in WITA (+8)
  assert.equal(normalizeDateToWitaIso('2026-03-14T16:30:00Z'), '2026-03-15');
  // 2026-03-14 15:59:59Z is still 2026-03-14 in WITA
  assert.equal(normalizeDateToWitaIso('2026-03-14T15:59:59Z'), '2026-03-14');
});

test('normalizeDateToWitaIso handles Date objects and invalid input', () => {
  const utcDate = new Date('2026-03-14T16:30:00Z');
  assert.equal(normalizeDateToWitaIso(utcDate), '2026-03-15');

  assert.equal(normalizeDateToWitaIso(''), null);
  assert.equal(normalizeDateToWitaIso(null), null);
  assert.equal(normalizeDateToWitaIso(undefined), null);
  assert.equal(normalizeDateToWitaIso('not-a-date'), null);
});

test('normalizeNumber parses plain, Indonesian, and US formatted numbers', () => {
  assert.equal(normalizeNumber(42.5), 42.5);
  assert.equal(normalizeNumber('100'), 100);
  assert.equal(normalizeNumber('1.234,56'), 1234.56);
  assert.equal(normalizeNumber('1,234.56'), 1234.56);
  assert.equal(normalizeNumber('Rp 1.500.000'), 1500000);
  assert.equal(normalizeNumber('', 7), 7);
  assert.equal(normalizeNumber(undefined, 9), 9);
  assert.equal(normalizeNumber('abc', 3), 3);
});

test('normalizeInteger truncates toward zero and uses fallback for invalid values', () => {
  assert.equal(normalizeInteger('12.9'), 12);
  assert.equal(normalizeInteger('-7.8'), -7);
  assert.equal(normalizeInteger('1.234,00'), 1234);
  assert.equal(normalizeInteger(null, 0), 0);
  assert.equal(normalizeInteger('oops', 5), 5);
});
