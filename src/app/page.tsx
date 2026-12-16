import LandingPortal from '@/components/LandingPortal';
import { normalizeWarehouseScope } from '@/lib/auth';
import { getSessionFromCookies } from '@/lib/server-auth';

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string }>;
}) {
  const session = await getSessionFromCookies().catch(() => null);
  const sp = await searchParams;

  return (
    <LandingPortal
      denied={typeof sp?.denied === 'string' ? sp.denied : null}
      user={
        session
          ? {
              id: session.id,
              username: session.username,
              namaLengkap: session.namaLengkap,
              role: session.role,
              warehouseScope: normalizeWarehouseScope(session.warehouseScope),
            }
          : null
      }
    />
  );
}
