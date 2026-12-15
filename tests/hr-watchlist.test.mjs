import test from 'node:test';
import assert from 'node:assert/strict';

import {
  filterHrWatchlistRows,
  matchesHrWatchlistQuery,
  normalizeHrWatchlistQuery,
  normalizeHrWatchlistStatusFilter,
  normalizeKodeOutlet,
  validateHrWatchlistCreatePayload,
  validateHrWatchlistPatchPayload,
} from '../src/lib/hr-watchlist.ts';

test('normalizeHrWatchlistStatusFilter only accepts AKTIF/SELESAI, defaults to ALL', () => {
  assert.equal(normalizeHrWatchlistStatusFilter('aktif'), 'AKTIF');
  assert.equal(normalizeHrWatchlistStatusFilter('SELESAI'), 'SELESAI');
  assert.equal(normalizeHrWatchlistStatusFilter('all'), 'ALL');
  assert.equal(normalizeHrWatchlistStatusFilter(''), 'ALL');
  assert.equal(normalizeHrWatchlistStatusFilter(undefined), 'ALL');
  assert.equal(normalizeHrWatchlistStatusFilter('pending'), 'ALL');
});

test('normalize helpers trim and normalize kode outlet/query', () => {
  assert.equal(normalizeKodeOutlet('  out-001  '), 'OUT-001');
  assert.equal(normalizeHrWatchlistQuery('  balikpapan  '), 'balikpapan');
});

test('validateHrWatchlistCreatePayload normalizes payload and applies defaults', () => {
  const result = validateHrWatchlistCreatePayload(
    {
      kodeOutlet: ' out-001 ',
      namaOutlet: '  Outlet A  ',
      kotaKab: '  Balikpapan ',
      tanggalMonitoring: '2026-03-01',
      statusPemantauan: 'selesai',
      catatan: '  cek ulang ',
    },
    { fallbackTodayWita: '2026-03-15' }
  );

  assert.equal(result.ok, true);
  if (result.ok) {
    assert.deepEqual(result.data, {
      kodeOutlet: 'OUT-001',
      namaOutlet: 'Outlet A',
      kotaKab: 'Balikpapan',
      tanggalMonitoring: '2026-03-01',
      statusPemantauan: 'SELESAI',
      catatan: 'cek ulang',
    });
  }
});

test('validateHrWatchlistCreatePayload enforces kodeOutlet and falls back safely for date/status', () => {
  const missingKode = validateHrWatchlistCreatePayload({}, { fallbackTodayWita: '2026-03-15' });
  assert.equal(missingKode.ok, false);
  if (!missingKode.ok) assert.match(missingKode.error, /kodeOutlet/i);

  const fallback = validateHrWatchlistCreatePayload(
    { kodeOutlet: 'OUT-002', namaOutlet: '', statusPemantauan: 'UNKNOWN', tanggalMonitoring: 'not-a-date' },
    { fallbackTodayWita: '2026-03-15' }
  );
  assert.equal(fallback.ok, true);
  if (fallback.ok) {
    assert.equal(fallback.data.kodeOutlet, 'OUT-002');
    assert.equal(fallback.data.namaOutlet, '');
    assert.equal(fallback.data.statusPemantauan, 'AKTIF');
    assert.equal(fallback.data.tanggalMonitoring, '2026-03-15');
    assert.equal(fallback.data.kotaKab, null);
    assert.equal(fallback.data.catatan, null);
  }
});

test('validateHrWatchlistPatchPayload requires kodeOutlet and at least one valid change', () => {
  const noKode = validateHrWatchlistPatchPayload({ statusPemantauan: 'AKTIF' }, { fallbackTodayWita: '2026-03-15' });
  assert.equal(noKode.ok, false);

  const noChange = validateHrWatchlistPatchPayload({ kodeOutlet: 'OUT-001' }, { fallbackTodayWita: '2026-03-15' });
  assert.equal(noChange.ok, false);
  if (!noChange.ok) assert.match(noChange.error, /perubahan/i);

  const badStatus = validateHrWatchlistPatchPayload(
    { kodeOutlet: 'OUT-001', statusPemantauan: 'PENDING' },
    { fallbackTodayWita: '2026-03-15' }
  );
  assert.equal(badStatus.ok, false);
  if (!badStatus.ok) assert.match(badStatus.error, /statusPemantauan/i);

  const ok = validateHrWatchlistPatchPayload(
    { kodeOutlet: 'out-001', statusPemantauan: 'selesai', catatan: '  selesai dipantau  ' },
    { fallbackTodayWita: '2026-03-15' }
  );
  assert.equal(ok.ok, true);
  if (ok.ok) {
    assert.deepEqual(ok.data, {
      kodeOutlet: 'OUT-001',
      statusPemantauan: 'SELESAI',
      catatan: 'selesai dipantau',
    });
  }
});

test('filterHrWatchlistRows filters by status and q (kode/nama/kota/catatan)', () => {
  const rows = [
    { kodeOutlet: 'OUT-001', namaOutlet: 'Anemone Balikpapan', kotaKab: 'Balikpapan', statusPemantauan: 'AKTIF', catatan: 'Prioritas HR' },
    { kodeOutlet: 'OUT-002', namaOutlet: 'Anemone Samarinda', kotaKab: 'Samarinda', statusPemantauan: 'SELESAI', catatan: 'Sudah aman' },
    { kodeOutlet: 'OUT-003', namaOutlet: 'Anemone Banjarmasin', kotaKab: 'Banjarmasin', statusPemantauan: 'AKTIF', catatan: null },
  ];

  assert.equal(matchesHrWatchlistQuery(rows[0], 'balik'), true);
  assert.equal(matchesHrWatchlistQuery(rows[1], 'prioritas'), false);
  assert.equal(matchesHrWatchlistQuery(rows[2], 'out-003'), true);

  const aktifOnly = filterHrWatchlistRows(rows, { status: 'AKTIF', q: '' });
  assert.deepEqual(aktifOnly.map((r) => r.kodeOutlet), ['OUT-001', 'OUT-003']);

  const queryOnly = filterHrWatchlistRows(rows, { status: 'ALL', q: 'samarinda' });
  assert.deepEqual(queryOnly.map((r) => r.kodeOutlet), ['OUT-002']);

  const combined = filterHrWatchlistRows(rows, { status: 'AKTIF', q: 'banjar' });
  assert.deepEqual(combined.map((r) => r.kodeOutlet), ['OUT-003']);

  const none = filterHrWatchlistRows(rows, { status: 'SELESAI', q: 'balikpapan' });
  assert.deepEqual(none, []);
});
