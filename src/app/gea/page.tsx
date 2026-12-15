import { redirect } from 'next/navigation';

import { getSessionFromCookies } from '@/lib/server-auth';
import WarehouseWorkspace from '@/components/WarehouseWorkspace';

export default async function GeaPage() {
  const session = await getSessionFromCookies().catch(() => null);
  if (!session) redirect('/login');

  return (
    <WarehouseWorkspace
      entity="GEA"
      user={{
        id: session.id,
        username: session.username,
        namaLengkap: session.namaLengkap,
        role: session.role,
      }}
    />
  );
}
