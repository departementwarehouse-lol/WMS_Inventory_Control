import { neon } from '@neondatabase/serverless';
import { drizzle, type NeonHttpDatabase } from 'drizzle-orm/neon-http';

import * as masterSchema from './schema/master';
import * as warehouseSchema from './schema/warehouse';

function requireEnv(
  name: 'DATABASE_URL_MASTER' | 'DATABASE_URL_EPIC' | 'DATABASE_URL_GEA'
): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `[db] Missing required environment variable "${name}". ` +
        'Set it in .env.local (development) or the deployment environment. ' +
        'Database URLs must never be hardcoded.'
    );
  }
  return value;
}

function createLazyDb<TSchema extends Record<string, unknown>>(
  envName: 'DATABASE_URL_MASTER' | 'DATABASE_URL_EPIC' | 'DATABASE_URL_GEA',
  schema: TSchema
): NeonHttpDatabase<TSchema> {
  let instance: NeonHttpDatabase<TSchema> | null = null;

  const getInstance = (): NeonHttpDatabase<TSchema> => {
    if (!instance) {
      const sql = neon(requireEnv(envName));
      instance = drizzle(sql, { schema });
    }
    return instance;
  };

  return new Proxy({} as NeonHttpDatabase<TSchema>, {
    get(_target, prop, receiver) {
      const db = getInstance() as unknown as Record<PropertyKey, unknown>;
      const value = Reflect.get(db, prop, receiver);
      return typeof value === 'function' ? value.bind(db) : value;
    },
  });
}

/**
 * DB_MASTER — global / shared data (users, master outlet, lead time, HR watchlist, app config).
 * Connection is initialized lazily on first use and reads DATABASE_URL_MASTER from the environment.
 */
export const dbMaster = createLazyDb('DATABASE_URL_MASTER', masterSchema);

/**
 * DB_EPIC — warehouse data for CV EPIC (schema identical to DB_GEA).
 * Connection is initialized lazily on first use and reads DATABASE_URL_EPIC from the environment.
 */
export const dbEpic = createLazyDb('DATABASE_URL_EPIC', warehouseSchema);

/**
 * DB_GEA — warehouse data for PT GEA (schema identical to DB_EPIC).
 * Connection is initialized lazily on first use and reads DATABASE_URL_GEA from the environment.
 */
export const dbGea = createLazyDb('DATABASE_URL_GEA', warehouseSchema);

export type WarehouseEntity = 'EPIC' | 'GEA';
export type WarehouseDb = typeof dbEpic;

/**
 * Returns the warehouse database for the given entity.
 * Throws a clear error when the entity is invalid.
 */
export function getWarehouseDb(entity: WarehouseEntity): WarehouseDb {
  switch (entity) {
    case 'EPIC':
      return dbEpic;
    case 'GEA':
      return dbGea;
    default: {
      // Exhaustiveness guard — also handles runtime values outside the union.
      const unexpected: never = entity;
      throw new Error(
        `[db] Invalid warehouse entity "${String(unexpected)}". Expected "EPIC" or "GEA".`
      );
    }
  }
}

export { masterSchema, warehouseSchema };
