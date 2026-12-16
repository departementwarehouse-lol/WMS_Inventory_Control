import { redirect } from 'next/navigation';

import { getSessionFromCookies } from '@/lib/server-auth';
import { canManageUsers } from '@/lib/user-admin';
import UsersClient from './UsersClient';

export default async function UsersPage() {
  const session = await getSessionFromCookies().catch(() => null);
  if (!session) redirect('/login?next=/users');
  if (!canManageUsers(session.role)) redirect('/');

  return (
    <UsersClient
      user={{
        id: session.id,
        username: session.username,
        namaLengkap: session.namaLengkap,
        role: session.role,
        warehouseScope: String(session.warehouseScope || 'ALL'),
      }}
    />
  );
}
