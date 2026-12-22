import { redirect } from 'next/navigation';

import { canAccessEntity, normalizeWarehouseScope } from '@/lib/auth';
import { getSessionFromCookies } from '@/lib/server-auth';
import MobileWmsApp from '@/components/mobile/MobileWmsApp';

type MobileEntity = 'EPIC' | 'GEA';

function isEntity(value: string): value is MobileEntity {
  return value === 'EPIC' || value === 'GEA';
}

export default async function MobilePage({
  searchParams,
}: {
  searchParams: Promise<{ entity?: string | string[] }>;
}) {
  const session = await getSessionFromCookies().catch(() => null);
  if (!session) redirect('/login?next=/m');

  const allowedEntities: MobileEntity[] = [];
  if (canAccessEntity(session, 'EPIC')) allowedEntities.push('EPIC');
  if (canAccessEntity(session, 'GEA')) allowedEntities.push('GEA');
  if (allowedEntities.length === 0) redirect('/');

  const sp = await searchParams;
  const rawEntity = Array.isArray(sp.entity) ? sp.entity[0] : sp.entity;
  const requested = String(rawEntity || '').trim().toUpperCase();
  const scope = normalizeWarehouseScope(session.warehouseScope);

  const initialEntity: MobileEntity =
    isEntity(requested) && allowedEntities.includes(requested)
      ? requested
      : scope === 'GEA'
        ? 'GEA'
        : 'EPIC';

  return (
    <MobileWmsApp
      user={{
        id: session.id,
        username: session.username,
        namaLengkap: session.namaLengkap,
        role: session.role,
        warehouseScope: scope,
      }}
      initialEntity={initialEntity}
      allowedEntities={allowedEntities}
    />
  );
}
