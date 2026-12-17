import test from 'node:test';
import assert from 'node:assert/strict';

import { computeFifoLayers } from '../src/lib/fifo.ts';
import { isInboundAcceptedStatus } from '../src/lib/warehouse.ts';

function close(actual, expected, tolerance = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${expected}, got ${actual}`);
}

test('FIFO: 2 lot beda harga dikonsumsi sebagian (lot tertua habis lebih dulu)', () => {
  const result = computeFifoLayers({
    stokAwal: 0,
    fallbackHpp: 0,
    inboundLots: [
      { id: 1, tanggal: '2026-01-01', noDokumen: 'PO-A', qtyLolosQc: 10, hargaSatuan: 1000 },
      { id: 2, tanggal: '2026-01-02', noDokumen: 'PO-B', qtyLolosQc: 10, hargaSatuan: 2000 },
    ],
    outboundEvents: [{ id: 7, tanggal: '2026-01-03', qty: 15 }],
  });

  assert.equal(result.remainingLayers.length, 1);
  assert.equal(result.remainingLayers[0].noDokumen, 'PO-B');
  close(result.remainingLayers[0].qtySisa, 5);
  close(result.remainingLayers[0].hargaSatuan, 2000);
  close(result.totalQtySisa, 5);
  close(result.totalNilaiSisaFifo, 10000);
  close(result.avgCostFifo, 2000);

  close(result.outboundValues['7'].nilaiFifo, 10 * 1000 + 5 * 2000);
  close(result.outboundValues['7'].avgHargaFifo, 20000 / 15);
});

test('FIFO: lot harga 0 memakai fallback HPP dan ditandai isFallbackHpp', () => {
  const result = computeFifoLayers({
    stokAwal: 0,
    fallbackHpp: 500,
    inboundLots: [
      { id: 1, tanggal: '2026-02-01', noDokumen: 'PO-ZERO', qtyLolosQc: 4, hargaSatuan: 0 },
    ],
    outboundEvents: [],
  });

  assert.equal(result.remainingLayers.length, 1);
  assert.equal(result.remainingLayers[0].isFallbackHpp, true);
  close(result.remainingLayers[0].hargaSatuan, 500);
  close(result.remainingLayers[0].nilai, 2000);
  close(result.totalNilaiSisaFifo, 2000);
  assert.equal(result.fallbackHppUsed, true);
});

test('FIFO: lot PENDING_QC tidak ikut masuk (hanya status QC diterima)', () => {
  const rawInbound = [
    { id: 1, tanggal: '2026-03-01', noDokumen: 'PO-OK', statusQc: 'PASSED', qtyLolosQc: 5, hargaSatuan: 100 },
    { id: 2, tanggal: '2026-03-02', noDokumen: 'PO-PENDING', statusQc: 'PENDING_QC', qtyLolosQc: 10, hargaSatuan: 200 },
    { id: 3, tanggal: '2026-03-03', noDokumen: 'PO-REJECT', statusQc: 'REJECTED', qtyLolosQc: 10, hargaSatuan: 300 },
  ];

  const acceptedLots = rawInbound
    .filter((r) => isInboundAcceptedStatus(r.statusQc))
    .map((r) => ({ id: r.id, tanggal: r.tanggal, noDokumen: r.noDokumen, qtyLolosQc: r.qtyLolosQc, hargaSatuan: r.hargaSatuan }));

  const result = computeFifoLayers({
    stokAwal: 0,
    fallbackHpp: 0,
    inboundLots: acceptedLots,
    outboundEvents: [],
  });

  assert.equal(result.remainingLayers.length, 1);
  assert.equal(result.remainingLayers[0].noDokumen, 'PO-OK');
  close(result.totalQtySisa, 5);
  close(result.totalNilaiSisaFifo, 500);
});

test('FIFO: stok awal tanpa lot memakai fallback HPP dan outbound melebihi lot tidak error', () => {
  const result = computeFifoLayers({
    stokAwal: 3,
    fallbackHpp: 400,
    inboundLots: [{ id: 1, tanggal: '2026-04-01', noDokumen: 'PO-A', qtyLolosQc: 2, hargaSatuan: 100 }],
    outboundEvents: [{ id: 9, tanggal: '2026-04-02', qty: 7 }],
  });

  assert.equal(result.remainingLayers.length, 0);
  close(result.totalQtySisa, 0);
  close(result.totalNilaiSisaFifo, 0);
  // 3 @400 (stok awal) + 2 @100 (lot) + 2 sisa @400 (fallback)
  close(result.outboundValues['9'].nilaiFifo, 3 * 400 + 2 * 100 + 2 * 400);
  assert.equal(result.fallbackHppUsed, true);
});
