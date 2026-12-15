import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function readSource(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

test('db/index.ts exports 3 lazy DB clients and warehouse selector', async () => {
  const db = await import('../src/db/index.ts');

  assert.equal(typeof db.dbMaster, 'object');
  assert.equal(typeof db.dbEpic, 'object');
  assert.equal(typeof db.dbGea, 'object');
  assert.equal(typeof db.getWarehouseDb, 'function');
  assert.equal(typeof db.masterSchema, 'object');
  assert.equal(typeof db.warehouseSchema, 'object');
});

test('getWarehouseDb maps EPIC/GEA to the correct client and rejects invalid entity', async () => {
  const db = await import('../src/db/index.ts');

  assert.equal(db.getWarehouseDb('EPIC'), db.dbEpic);
  assert.equal(db.getWarehouseDb('GEA'), db.dbGea);

  assert.throws(
    () => db.getWarehouseDb('INVALID'),
    /Invalid warehouse entity/i
  );
});

test('db/index.ts uses env-based Neon connections (no hardcoded DB URL/credentials)', () => {
  const source = readSource('src/db/index.ts');

  assert.match(source, /DATABASE_URL_MASTER/);
  assert.match(source, /DATABASE_URL_EPIC/);
  assert.match(source, /DATABASE_URL_GEA/);
  assert.match(source, /createLazyDb/);

  // Must not contain hardcoded Neon/postgres credential URLs.
  assert.doesNotMatch(source, /postgres(?:ql)?:\/\//i);
  assert.doesNotMatch(source, /neondb_owner/i);
  assert.doesNotMatch(source, /npg_[A-Za-z0-9]+/);
});

test('drizzle config files exist for master/epic/gea and point to env vars', () => {
  const master = readSource('drizzle.master.config.ts');
  const epic = readSource('drizzle.epic.config.ts');
  const gea = readSource('drizzle.gea.config.ts');

  assert.match(master, /DATABASE_URL_MASTER/);
  assert.match(master, /schema\/master\.ts/);
  assert.match(epic, /DATABASE_URL_EPIC/);
  assert.match(epic, /schema\/warehouse\.ts/);
  assert.match(gea, /DATABASE_URL_GEA/);
  assert.match(gea, /schema\/warehouse\.ts/);

  for (const src of [master, epic, gea]) {
    assert.doesNotMatch(src, /postgres(?:ql)?:\/\//i);
    assert.doesNotMatch(src, /npg_[A-Za-z0-9]+/);
  }
});
