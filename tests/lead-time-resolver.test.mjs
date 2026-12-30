import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildOutletLeadTimeMap,
  findResolvedOutlet,
  normalizeOutletKey,
} from '../src/lib/lead-time-resolver.ts';

const masters = [
  { kodeOutlet: 'OUT-001', namaOutlet: 'Toko Sejahtera' },
  { kodeOutlet: 'OUT-002', namaOutlet: 'Toko Makmur' },
];

const leads = [
  { kodeOutlet: 'out-001 ', namaOutlet: 'Toko Sejahtera', leadTimeHari: 4 },
  { kodeOutlet: 'OUT-002', namaOutlet: 'Toko Makmur', leadTimeHari: 2 },
];

test('normalizeOutletKey trims and uppercases outlet tokens', () => {
  assert.equal(normalizeOutletKey('  out-001 '), 'OUT-001');
  assert.equal(normalizeOutletKey(null), '');
  assert.equal(normalizeOutletKey(undefined), '');
});

test('buildOutletLeadTimeMap matches kode_outlet case/space-insensitively and returns canonical master data', () => {
  const map = buildOutletLeadTimeMap([' out-001 '], masters, leads);
  const res = map.get('OUT-001');
  assert.ok(res);
  assert.equal(res.foundInMaster, true);
  assert.equal(res.kodeOutlet, 'OUT-001');
  assert.equal(res.namaOutlet, 'Toko Sejahtera');
  assert.equal(res.leadTimeHari, 4);
});

test('buildOutletLeadTimeMap falls back to matching nama_outlet when input is an outlet name', () => {
  const map = buildOutletLeadTimeMap([' toko makmur '], masters, leads);
  const res = map.get('TOKO MAKMUR');
  assert.ok(res);
  assert.equal(res.foundInMaster, true);
  assert.equal(res.kodeOutlet, 'OUT-002');
  assert.equal(res.namaOutlet, 'Toko Makmur');
  assert.equal(res.leadTimeHari, 2);
});

test('buildOutletLeadTimeMap returns foundInMaster=false and null lead for unknown outlet', () => {
  const map = buildOutletLeadTimeMap(['OUTLET-BARU'], masters, leads);
  const res = map.get('OUTLET-BARU');
  assert.ok(res);
  assert.equal(res.foundInMaster, false);
  assert.equal(res.kodeOutlet, 'OUTLET-BARU');
  assert.equal(res.namaOutlet, 'OUTLET-BARU');
  assert.equal(res.leadTimeHari, null);
});

test('buildOutletLeadTimeMap keeps master found but lead null when lead_time_outlet row is absent', () => {
  const map = buildOutletLeadTimeMap(['OUT-003'], [
    ...masters,
    { kodeOutlet: 'OUT-003', namaOutlet: 'Toko Baru' },
  ], leads);
  const res = map.get('OUT-003');
  assert.ok(res);
  assert.equal(res.foundInMaster, true);
  assert.equal(res.namaOutlet, 'Toko Baru');
  assert.equal(res.leadTimeHari, null);
});

test('findResolvedOutlet prioritizes kodeOutlet then falls back to namaOutlet', () => {
  const map = buildOutletLeadTimeMap(['OUT-001', 'Toko Makmur'], masters, leads);
  assert.equal(findResolvedOutlet(map, 'out-001', null)?.leadTimeHari, 4);
  assert.equal(findResolvedOutlet(map, 'UNKNOWN', 'toko makmur')?.kodeOutlet, 'OUT-002');
  assert.equal(findResolvedOutlet(map, 'UNKNOWN', 'UNKNOWN NAME'), null);
});
