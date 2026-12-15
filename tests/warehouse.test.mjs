import test from 'node:test';
import assert from 'node:assert/strict';

import {
  canTransitionOutboundStatus,
  computeSelisihHari,
  computeStockSaldo,
  diffDaysIso,
  getStockStatus,
  getTodayWitaIso,
  monthRange,
} from '../src/lib/warehouse.ts';

test('computeStockSaldo uses stok_awal + inbound_lolos_qc - outbound_non_cancelled + penyesuaian_opname_approved', () => {
  assert.equal(
    computeStockSaldo({
      stokAwal: 100,
      totalInboundLolosQc: 40,
      totalOutboundNonCancelled: 25,
      penyesuaianOpnameApproved: -3,
    }),
    112
  );

  assert.equal(
    computeStockSaldo({
      stokAwal: 10,
      totalInboundLolosQc: 0,
      totalOutboundNonCancelled: 15,
      penyesuaianOpnameApproved: 0,
    }),
    -5
  );
});

test('getStockStatus marks HABIS/MENIPIS/AMAN with correct priority', () => {
  assert.equal(getStockStatus(0, 10), 'HABIS');
  assert.equal(getStockStatus(-2, 10), 'HABIS');
  assert.equal(getStockStatus(1, 10), 'MENIPIS');
  assert.equal(getStockStatus(10, 10), 'MENIPIS'); // <= min_stok
  assert.equal(getStockStatus(11, 10), 'AMAN');
});

test('canTransitionOutboundStatus enforces DRAFT->PICKED->DISPATCHED->DELIVERED and allows CANCELLED', () => {
  assert.equal(canTransitionOutboundStatus('DRAFT', 'PICKED'), true);
  assert.equal(canTransitionOutboundStatus('PICKED', 'DISPATCHED'), true);
  assert.equal(canTransitionOutboundStatus('DISPATCHED', 'DELIVERED'), true);

  // invalid jumps
  assert.equal(canTransitionOutboundStatus('DRAFT', 'DISPATCHED'), false);
  assert.equal(canTransitionOutboundStatus('DRAFT', 'DELIVERED'), false);
  assert.equal(canTransitionOutboundStatus('PICKED', 'DRAFT'), false);
  assert.equal(canTransitionOutboundStatus('DELIVERED', 'PICKED'), false);

  // cancellation
  assert.equal(canTransitionOutboundStatus('DRAFT', 'CANCELLED'), true);
  assert.equal(canTransitionOutboundStatus('PICKED', 'CANCELLED'), true);
  assert.equal(canTransitionOutboundStatus('DISPATCHED', 'CANCELLED'), true);
  assert.equal(canTransitionOutboundStatus('DELIVERED', 'CANCELLED'), false);
});

test('computeSelisihHari returns actual-vs-lead-time difference (positive = late)', () => {
  assert.equal(
    computeSelisihHari({ tanggalOrder: '2026-03-01', tglAktualTiba: '2026-03-05', leadTimeHari: 3 }),
    1
  );
  assert.equal(
    computeSelisihHari({ tanggalOrder: '2026-03-01', tglAktualTiba: '2026-03-04', leadTimeHari: 3 }),
    0
  );
  assert.equal(
    computeSelisihHari({ tanggalOrder: '2026-03-01', tglAktualTiba: '2026-03-03', leadTimeHari: 3 }),
    -1
  );
  assert.equal(
    computeSelisihHari({ tanggalOrder: '2026-03-01', tglAktualTiba: 'bad', leadTimeHari: 3 }),
    null
  );
});

test('WITA date helper and monthRange are deterministic', () => {
  // 2026-03-14 16:30:00Z is 2026-03-15 in WITA
  assert.equal(getTodayWitaIso(new Date('2026-03-14T16:30:00Z')), '2026-03-15');
  assert.equal(diffDaysIso('2026-03-01', '2026-03-05'), 4);
  assert.deepEqual(monthRange('2026-02'), { start: '2026-02-01', end: '2026-02-28' });
});
