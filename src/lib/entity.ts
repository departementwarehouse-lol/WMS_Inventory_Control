export const WAREHOUSE_ENTITIES = ['EPIC', 'GEA'] as const;

export type WarehouseEntity = (typeof WAREHOUSE_ENTITIES)[number];

const ENTITY_LABELS: Record<WarehouseEntity, string> = {
  EPIC: 'CV EPIC',
  GEA: 'PT GEA',
};

const ENTITY_DB_ENV_KEYS: Record<WarehouseEntity, 'DATABASE_URL_EPIC' | 'DATABASE_URL_GEA'> = {
  EPIC: 'DATABASE_URL_EPIC',
  GEA: 'DATABASE_URL_GEA',
};

export function isWarehouseEntity(value: unknown): value is WarehouseEntity {
  return typeof value === 'string' && (WAREHOUSE_ENTITIES as readonly string[]).includes(value.toUpperCase());
}

/**
 * Normalizes an entity string to the canonical WarehouseEntity ('EPIC' | 'GEA').
 * Accepts case-insensitive input and common aliases.
 * Throws on invalid input.
 */
export function normalizeWarehouseEntity(value: unknown): WarehouseEntity {
  if (typeof value !== 'string') {
    throw new Error(`[entity] Invalid warehouse entity type "${String(value)}". Expected "EPIC" or "GEA".`);
  }

  const normalized = value.trim().toUpperCase();
  if (normalized === 'EPIC' || normalized === 'CV EPIC') return 'EPIC';
  if (normalized === 'GEA' || normalized === 'PT GEA') return 'GEA';

  throw new Error(`[entity] Invalid warehouse entity "${value}". Expected "EPIC" or "GEA".`);
}

export function getWarehouseLabel(entity: WarehouseEntity): string {
  return ENTITY_LABELS[entity];
}

export function getWarehouseDbEnvKey(entity: WarehouseEntity): 'DATABASE_URL_EPIC' | 'DATABASE_URL_GEA' {
  return ENTITY_DB_ENV_KEYS[entity];
}

export function getWarehouseSchemaName(entity: WarehouseEntity): string {
  // Both warehouse DBs use the same logical schema definition in code.
  return `warehouse_${entity.toLowerCase()}`;
}
