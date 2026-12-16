import { redirect } from 'next/navigation';

import { canAccessEntity, normalizeWarehouseScope } from '@/lib/auth';
import { getSessionFromCookies } from '@/lib/server-auth';
import WarehouseWorkspace from '@/components/WarehouseWorkspace';

export default async function EpicPage() {
  const session = await getSessionFromCookies().catch(() => null);
  if (!session) redirect('/login?entity=EPIC&next=/epic');

  if (!canAccessEntity(session, 'EPIC')) {
    const scope = normalizeWarehouseScope(session.warehouseScope);
    redirect(scope === 'GEA' ? '/gea?denied=epic' : '/?denied=epic');
  }

  return (
    <WarehouseWorkspace
      entity="EPIC"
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
