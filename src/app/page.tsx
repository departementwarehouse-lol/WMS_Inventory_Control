import { redirect } from 'next/navigation';

import { getSessionFromCookies } from '@/lib/server-auth';

export default async function HomePage() {
  let hasSession = false;
  try {
    const session = await getSessionFromCookies();
    hasSession = !!session;
  } catch {
    hasSession = false;
  }

  redirect(hasSession ? '/overview' : '/login');
}
