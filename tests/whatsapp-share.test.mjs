import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildWaUrl,
  normalizeWaPhone,
  shareOrOpenWa,
} from '../src/lib/whatsapp-share.ts';

test('normalizeWaPhone: nomor lokal 08... diubah menjadi 628...', () => {
  assert.equal(normalizeWaPhone('081234567890'), '6281234567890');
  assert.equal(normalizeWaPhone('0812-3456-7890'), '6281234567890');
  assert.equal(normalizeWaPhone('0812 3456 7890'), '6281234567890');
  assert.equal(normalizeWaPhone('(0812) 3456.7890'), '6281234567890');
});

test('normalizeWaPhone: nomor 62... / +62... dipertahankan (hanya digit)', () => {
  assert.equal(normalizeWaPhone('6281234567890'), '6281234567890');
  assert.equal(normalizeWaPhone('+62 812-3456-7890'), '6281234567890');
  assert.equal(normalizeWaPhone('62 812 3456 789'), '628123456789');
});

test('normalizeWaPhone: input tidak valid menghasilkan string kosong', () => {
  assert.equal(normalizeWaPhone(''), '');
  assert.equal(normalizeWaPhone('   '), '');
  assert.equal(normalizeWaPhone('abc'), '');
  assert.equal(normalizeWaPhone('12345'), '');
  assert.equal(normalizeWaPhone('0812'), '');
  assert.equal(normalizeWaPhone('1234567890123456'), '');
  assert.equal(normalizeWaPhone('0812345678901234'), '');
});

test('buildWaUrl: phone valid membentuk wa.me dengan nomor tujuan', () => {
  assert.equal(
    buildWaUrl('0812-3456-7890', 'Halo'),
    'https://wa.me/6281234567890?text=Halo'
  );
  assert.equal(
    buildWaUrl('628123456789', 'Halo'),
    'https://wa.me/628123456789?text=Halo'
  );
});

test('buildWaUrl: phone kosong/invalid memakai wa.me tanpa nomor', () => {
  assert.equal(buildWaUrl('', 'Halo'), 'https://wa.me/?text=Halo');
  assert.equal(buildWaUrl('abc', 'Halo'), 'https://wa.me/?text=Halo');
  assert.equal(buildWaUrl('123', 'Halo'), 'https://wa.me/?text=Halo');
});

test('buildWaUrl: encode karakter khusus &, ?, #, dan newline', () => {
  const text = 'Diskon & promo? Cek #promo\nBaris kedua';
  const encoded = encodeURIComponent(text);
  const url = buildWaUrl('081234567890', text);

  assert.equal(url, `https://wa.me/6281234567890?text=${encoded}`);
  assert.ok(url.includes('%26'), '& harus ter-encode');
  assert.ok(url.includes('%3F'), '? harus ter-encode');
  assert.ok(url.includes('%23'), '# harus ter-encode');
  assert.ok(url.includes('%0A'), 'newline harus ter-encode');
  assert.equal(url.split('?').length, 2, 'hanya ada satu pemisah query');
  assert.equal(url.split('#').length, 1, 'tidak ada raw # di URL');
  assert.equal(url.split('\n').length, 1, 'tidak ada newline mentah di URL');
});

test('shareOrOpenWa tersedia sebagai fungsi', () => {
  assert.equal(typeof shareOrOpenWa, 'function');
});
