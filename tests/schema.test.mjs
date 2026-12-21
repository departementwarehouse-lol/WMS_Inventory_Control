import test from 'node:test';
import assert from 'node:assert/strict';
import { getTableName } from 'drizzle-orm';

import * as master from '../src/db/schema/master.ts';
import * as warehouse from '../src/db/schema/warehouse.ts';

function getColumnKeys(table) {
  // Drizzle table columns are exposed as enumerable properties on the table object.
  return Object.keys(table).filter((key) => {
    const value = table[key];
    return value && typeof value === 'object' && 'name' in value && 'columnType' in value;
  });
}

test('master schema exports the expected DB_MASTER tables', () => {
  assert.equal(getTableName(master.users), 'users');
  assert.equal(getTableName(master.masterOutlet), 'master_outlet');
  assert.equal(getTableName(master.leadTimeOutlet), 'lead_time_outlet');
  assert.equal(getTableName(master.hrWatchlist), 'hr_watchlist');
  assert.equal(getTableName(master.appConfig), 'app_config');
});

test('master.users has required auth/role columns', () => {
  const cols = getColumnKeys(master.users);
  for (const required of ['id', 'username', 'passwordHash', 'namaLengkap', 'role', 'aktif', 'createdAt']) {
    assert.ok(cols.includes(required), `users missing column ${required}`);
  }
});

test('warehouse schema exports the expected EPIC/GEA tables', () => {
  assert.equal(getTableName(warehouse.masterBarang), 'master_barang');
  assert.equal(getTableName(warehouse.inboundLog), 'inbound_log');
  assert.equal(getTableName(warehouse.outboundLog), 'outbound_log');
  assert.equal(getTableName(warehouse.stockOpname), 'stock_opname');
  assert.equal(getTableName(warehouse.stockProjection), 'stock_projection');
  assert.equal(getTableName(warehouse.pengajuanOrder), 'pengajuan_order');
});

test('warehouse.stockProjection has required projection columns', () => {
  const cols = getColumnKeys(warehouse.stockProjection);
  for (const required of [
    'id',
    'periode',
    'kodeBarang',
    'qtyProyeksi',
    'catatan',
    'updatedBy',
    'updatedAt',
  ]) {
    assert.ok(cols.includes(required), `stock_projection missing column ${required}`);
  }
});

test('warehouse.outboundLog has key distribution columns', () => {
  const cols = getColumnKeys(warehouse.outboundLog);
  for (const required of [
    'id',
    'noDo',
    'tanggalOrder',
    'kodeOutlet',
    'kodeBarang',
    'qty',
    'status',
    'createdAt',
  ]) {
    assert.ok(cols.includes(required), `outbound_log missing column ${required}`);
  }
});

test('warehouse.masterBarang has stock/hpp columns', () => {
  const cols = getColumnKeys(warehouse.masterBarang);
  for (const required of ['kodeBarang', 'namaBarang', 'satuan', 'stokAwal', 'minStok', 'hppSatuan', 'aktif']) {
    assert.ok(cols.includes(required), `master_barang missing column ${required}`);
  }
});
