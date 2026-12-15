import { redirect } from 'next/navigation';

import { getSessionFromCookies } from '@/lib/server-auth';
import OverviewClient from './OverviewClient';

export default async function OverviewPage() {
  const session = await getSessionFromCookies().catch(() => null);
  if (!session) {
    redirect('/login');
  }

  return (
    <OverviewClient
      user={{
        id: session.id,
        username: session.username,
        namaLengkap: session.namaLengkap,
        role: session.role,
      }}
    />
  );
}
