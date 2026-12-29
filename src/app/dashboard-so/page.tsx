import { redirect } from 'next/navigation';

import { canViewOpnameResults } from '@/lib/opname-access';
import { getSessionFromCookies } from '@/lib/server-auth';
import DashboardSoClient from './DashboardSoClient';

export default async function DashboardSoPage() {
  const session = await getSessionFromCookies().catch(() => null);
  if (!session) redirect('/login?next=/dashboard-so');
  if (!canViewOpnameResults(session.role)) redirect('/');

  return (
    <DashboardSoClient
      user={{
        id: session.id,
        username: session.username,
        namaLengkap: session.namaLengkap,
        role: session.role,
      }}
    />
  );
}
