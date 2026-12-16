import { redirect } from 'next/navigation';

import { canAccessOverview, normalizeWarehouseScope } from '@/lib/auth';
import { getSessionFromCookies } from '@/lib/server-auth';
import OverviewClient from './OverviewClient';

export default async function OverviewPage() {
  const session = await getSessionFromCookies().catch(() => null);
  if (!session) {
    redirect('/login?entity=OVERVIEW&next=/overview');
  }

  if (!canAccessOverview(session)) {
    const scope = normalizeWarehouseScope(session.warehouseScope);
    redirect(scope === 'EPIC' ? '/epic' : scope === 'GEA' ? '/gea' : '/');
  }

  return (
    <OverviewClient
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
