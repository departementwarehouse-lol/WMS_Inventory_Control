import { redirect } from 'next/navigation';

import { canAccessEntity, normalizeWarehouseScope } from '@/lib/auth';
import { getSessionFromCookies } from '@/lib/server-auth';
import WarehouseWorkspace from '@/components/WarehouseWorkspace';

export default async function GeaPage() {
  const session = await getSessionFromCookies().catch(() => null);
  if (!session) redirect('/login?entity=GEA&next=/gea');

  if (!canAccessEntity(session, 'GEA')) {
    const scope = normalizeWarehouseScope(session.warehouseScope);
    redirect(scope === 'EPIC' ? '/epic?denied=gea' : '/?denied=gea');
  }

  return (
    <WarehouseWorkspace
      entity="GEA"
      user={{
        id: session.id,
        username: session.username,
        namaLengkap: session.namaLengkap,
        role: session.role,
        warehouseScope: normalizeWarehouseScope(session.warehouseScope),
      }}
    />
  );
}
