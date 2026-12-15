import test from 'node:test';
import assert from 'node:assert/strict';

import {
  WAREHOUSE_ENTITIES,
  getWarehouseDbEnvKey,
  getWarehouseLabel,
  getWarehouseSchemaName,
  isWarehouseEntity,
  normalizeWarehouseEntity,
} from '../src/lib/entity.ts';

test('warehouse entities are exactly EPIC and GEA', () => {
  assert.deepEqual([...WAREHOUSE_ENTITIES], ['EPIC', 'GEA']);
});

test('isWarehouseEntity accepts canonical and case-insensitive values', () => {
  assert.equal(isWarehouseEntity('EPIC'), true);
  assert.equal(isWarehouseEntity('GEA'), true);
  assert.equal(isWarehouseEntity('epic'), true);
  assert.equal(isWarehouseEntity('gea'), true);
  assert.equal(isWarehouseEntity('MASTER'), false);
  assert.equal(isWarehouseEntity(''), false);
  assert.equal(isWarehouseEntity(null), false);
});

test('normalizeWarehouseEntity normalizes aliases and rejects invalid values', () => {
  assert.equal(normalizeWarehouseEntity('epic'), 'EPIC');
  assert.equal(normalizeWarehouseEntity(' PT GEA '), 'GEA');
  assert.equal(normalizeWarehouseEntity('CV EPIC'), 'EPIC');

  assert.throws(() => normalizeWarehouseEntity('MASTER'), /Invalid warehouse entity/i);
  assert.throws(() => normalizeWarehouseEntity(''), /Invalid warehouse entity/i);
  assert.throws(() => normalizeWarehouseEntity(123), /Invalid warehouse entity/i);
});

test('entity helpers map to correct labels, env keys, and schema names', () => {
  assert.equal(getWarehouseLabel('EPIC'), 'CV EPIC');
  assert.equal(getWarehouseLabel('GEA'), 'PT GEA');

  assert.equal(getWarehouseDbEnvKey('EPIC'), 'DATABASE_URL_EPIC');
  assert.equal(getWarehouseDbEnvKey('GEA'), 'DATABASE_URL_GEA');

  assert.equal(getWarehouseSchemaName('EPIC'), 'warehouse_epic');
  assert.equal(getWarehouseSchemaName('GEA'), 'warehouse_gea');
});
