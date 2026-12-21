import { redirect } from 'next/navigation';

import { getSessionFromCookies } from '@/lib/server-auth';
import DashboardSoClient from './DashboardSoClient';

const MANAGERIAL_ROLES = new Set(['SPV', 'SUPERVISOR', 'HOD', 'SUPER_ADMIN']);

export default async function DashboardSoPage() {
  const session = await getSessionFromCookies().catch(() => null);
  if (!session) redirect('/login?next=/dashboard-so');
  const role = String(session.role || '').trim().toUpperCase();
  if (!MANAGERIAL_ROLES.has(role)) redirect('/');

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
