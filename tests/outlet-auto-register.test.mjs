import test from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyOutletCategory,
  estimateJntLeadTimeDays,
} from '../src/lib/outlet-auto-register.ts';

test('classifyOutletCategory: nama berawalan ANEMONE adalah OUTLET', () => {
  assert.equal(classifyOutletCategory('ANEMONE Denpasar'), 'OUTLET');
  assert.equal(classifyOutletCategory('  anemone store 2 '), 'OUTLET');
  assert.equal(classifyOutletCategory('ANEMONEX'), 'OUTLET');
});

test('classifyOutletCategory: PT/CV/perorangan/instansi adalah CUST_PRIBADI', () => {
  assert.equal(classifyOutletCategory('PT Maju Jaya'), 'CUST_PRIBADI');
  assert.equal(classifyOutletCategory('CV Sumber Rejeki'), 'CUST_PRIBADI');
  assert.equal(classifyOutletCategory('Budi Santoso'), 'CUST_PRIBADI');
  assert.equal(classifyOutletCategory('Dinas Pendidikan'), 'CUST_PRIBADI');
  assert.equal(classifyOutletCategory(''), 'CUST_PRIBADI');
});

test('estimateJntLeadTimeDays: EPIC dihitung dari Denpasar, GEA dari Tangerang', () => {
  // Sesama kota asal
  assert.equal(estimateJntLeadTimeDays('EPIC', 'Denpasar'), 1);
  assert.equal(estimateJntLeadTimeDays('EPIC', 'Kota Denpasar, Bali'), 1);
  assert.equal(estimateJntLeadTimeDays('GEA', 'Tangerang'), 1);
  assert.equal(estimateJntLeadTimeDays('GEA', 'Kota Tangerang, Banten'), 1);

  // Jawa/Bali 2-4 hari
  assert.equal(estimateJntLeadTimeDays('EPIC', 'Badung, Bali'), 2);
  assert.equal(estimateJntLeadTimeDays('EPIC', 'Jakarta'), 3);
  assert.equal(estimateJntLeadTimeDays('EPIC', 'Surabaya, Jawa Timur'), 3);
  assert.equal(estimateJntLeadTimeDays('GEA', 'Jakarta'), 2);
  assert.equal(estimateJntLeadTimeDays('GEA', 'Bandung, Jawa Barat'), 3);
  assert.equal(estimateJntLeadTimeDays('GEA', 'Denpasar, Bali'), 4);

  // Luar Jawa (Sumatera/Kalimantan/Sulawesi) 4-6 hari
  for (const [entity, kota] of [
    ['EPIC', 'Medan, Sumatera Utara'],
    ['GEA', 'Palembang, Sumatera Selatan'],
    ['EPIC', 'Balikpapan, Kalimantan Timur'],
    ['GEA', 'Banjarmasin, Kalimantan Selatan'],
    ['EPIC', 'Makassar, Sulawesi Selatan'],
    ['GEA', 'Manado, Sulawesi Utara'],
    ['GEA', 'Mataram, NTB'],
  ]) {
    const days = estimateJntLeadTimeDays(entity, kota);
    assert.ok(days >= 4 && days <= 6, `${entity} ${kota} -> ${days} harus 4-6 hari`);
  }

  // Indonesia Timur/Papua/Maluku 6-9 hari
  for (const [entity, kota] of [
    ['EPIC', 'Kupang, NTT'],
    ['EPIC', 'Ambon, Maluku'],
    ['GEA', 'Ternate, Maluku Utara'],
    ['EPIC', 'Jayapura, Papua'],
    ['GEA', 'Sorong, Papua Barat'],
    ['EPIC', 'Merauke, Papua Selatan'],
  ]) {
    const days = estimateJntLeadTimeDays(entity, kota);
    assert.ok(days >= 6 && days <= 9, `${entity} ${kota} -> ${days} harus 6-9 hari`);
  }
});

test('estimateJntLeadTimeDays: rute dari Denpasar dan Tangerang menghasilkan estimasi berbeda', () => {
  assert.ok(estimateJntLeadTimeDays('EPIC', 'Denpasar') < estimateJntLeadTimeDays('EPIC', 'Surabaya'));
  assert.ok(estimateJntLeadTimeDays('EPIC', 'Surabaya') < estimateJntLeadTimeDays('EPIC', 'Jayapura'));
  assert.ok(estimateJntLeadTimeDays('GEA', 'Tangerang') < estimateJntLeadTimeDays('GEA', 'Medan'));
  assert.ok(estimateJntLeadTimeDays('GEA', 'Medan') < estimateJntLeadTimeDays('GEA', 'Jayapura'));
  assert.equal(estimateJntLeadTimeDays('EPIC', ''), 3);
});
