import { asc, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';

import { dbMaster } from '@/db';
import { masterOutlet } from '@/db/schema/master';
import { canManageUsers } from '@/lib/user-admin';
import { getSessionFromCookies } from '@/lib/server-auth';
import HrWatchlistClient from './HrWatchlistClient';

type MasterOutletOption = {
  kodeOutlet: string;
  namaOutlet: string;
  kotaKab: string | null;
};

export default async function HrWatchlistPage({ searchParams }: { searchParams?: Promise<{ from?: string }> }) {
  const session = await getSessionFromCookies().catch(() => null);
  if (!session) redirect('/login?next=/hr-watchlist');
  if (!canManageUsers(session.role)) redirect('/');

  let outletOptions: MasterOutletOption[] = [];
  const role = String(session.role || '').trim().toUpperCase();
  const isSpv = role === 'SPV';

  // Outlet options for SPV create/edit form.
  if (isSpv) {
    try {
      outletOptions = await dbMaster
        .select({
          kodeOutlet: masterOutlet.kodeOutlet,
          namaOutlet: masterOutlet.namaOutlet,
          kotaKab: masterOutlet.kotaKab,
        })
        .from(masterOutlet)
        .where(eq(masterOutlet.aktif, true))
        .orderBy(asc(masterOutlet.namaOutlet), asc(masterOutlet.kodeOutlet));
    } catch {
      // Keep page usable even if master outlet list cannot be loaded.
      outletOptions = [];
    }
  }

  const sp = (await searchParams) ?? {};
  const fromRaw = String(sp.from ?? '').trim().toUpperCase();
  const initialFrom = fromRaw === 'EPIC' || fromRaw === 'GEA' || fromRaw === 'ALL' ? fromRaw : 'ALL';

  return (
    <HrWatchlistClient
      user={{
        id: session.id,
        username: session.username,
        namaLengkap: session.namaLengkap,
        role: session.role,
      }}
      outletOptions={outletOptions}
      initialFrom={initialFrom}
    />
  );
}