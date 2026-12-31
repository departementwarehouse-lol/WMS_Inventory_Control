import { NextResponse } from 'next/server';

import { getWarehouseDb, type WarehouseDb } from '@/db';
import { canAccessEntity, normalizeWarehouseScope } from './auth';
import { normalizeWarehouseEntity, type WarehouseEntity } from './entity';
import { getSessionFromCookies } from './server-auth';

export type WarehouseContext = {
  ok: true;
  session: { id: number; username: string; namaLengkap: string; role: string; warehouseScope: string };
  entity: WarehouseEntity;
  db: WarehouseDb;
};

export type WarehouseContextError = {
  ok: false;
  response: NextResponse;
};

export async function requireWarehouseContext(entityParam: string): Promise<WarehouseContext | WarehouseContextError> {
  const session = await getSessionFromCookies();
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json({ ok: false, error: 'Belum login.' }, { status: 401 }),
    };
  }

  let entity: WarehouseEntity;
  try {
    entity = normalizeWarehouseEntity(entityParam);
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { ok: false, error: 'Entity tidak valid. Gunakan EPIC atau GEA.' },
        { status: 400 }
      ),
    };
  }

  if (!canAccessEntity(session, entity)) {
    const scope = normalizeWarehouseScope(session.warehouseScope);
    const allowedLabel = scope === 'EPIC' ? 'CV. EPIC' : scope === 'GEA' ? 'PT. GEA' : 'entitas yang diizinkan';
    return {
      ok: false,
      response: NextResponse.json(
        {
          ok: false,
          error: `Akses ditolak. Akun ini hanya memiliki akses ke ${allowedLabel}.`,
        },
        { status: 403 }
      ),
    };
  }

  const db = getWarehouseDb(entity);
  return {
    ok: true,
    session: {
      id: session.id,
      username: session.username,
      namaLengkap: session.namaLengkap,
      role: session.role,
      warehouseScope: normalizeWarehouseScope(session.warehouseScope),
    },
    entity,
    db,
  };
}

export function jsonError(message: string, status = 400, code?: string) {
  return NextResponse.json({ ok: false, error: message, ...(code ? { code } : {}) }, { status });
}
