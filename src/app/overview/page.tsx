import { getSessionFromCookies } from '@/lib/server-auth';
import OverviewClient from './OverviewClient';

export default async function OverviewPage() {
  const session = await getSessionFromCookies().catch(() => null);

  return <OverviewClient user={session} />;
}
