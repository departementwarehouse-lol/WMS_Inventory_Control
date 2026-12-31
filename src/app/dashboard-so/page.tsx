import { getSessionFromCookies } from '@/lib/server-auth';
import DashboardSoClient from './DashboardSoClient';

export default async function DashboardSoPage() {
  const session = await getSessionFromCookies().catch(() => null);

  return <DashboardSoClient user={session} />;
}
