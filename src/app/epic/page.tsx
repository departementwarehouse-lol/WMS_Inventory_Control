import { redirect } from 'next/navigation';

import { canAccessEntity, normalizeWarehouseScope } from '@/lib/auth';
import { getSessionFromCookies } from '@/lib/server-auth';
import WarehouseWorkspace from '@/components/WarehouseWorkspace';

export default async function EpicPage() {
  const session = await getSessionFromCookies().catch(() => null);
  if (!session) redirect('/login?entity=EPIC&next=/epic');

  if (!canAccessEntity(session, 'EPIC')) {
    const scope = normalizeWarehouseScope(session.warehouseScope);
    redirect(scope === 'GEA' ? '/gea?denied=epic' : '/?denied=epic');
  }

  return (
    <>
      <style>{`@media (min-width: 768px) { .wms-mobile-only { display: none !important; } }`}</style>
      <div className="wms-mobile-only" style={{ padding: '9px 14px', background: 'var(--brand-soft)', borderBottom: '1px solid var(--brand-border)', fontSize: 12, color: 'var(--text-muted)', textAlign: 'center' }}>
        Sedang pakai HP? <a href="/m?entity=EPIC" style={{ color: 'var(--brand-primary)', fontWeight: 800, textDecoration: 'none' }}>Buka Mode Mobile (/m)</a>
      </div>
      <WarehouseWorkspace
        entity="EPIC"
        user={{
          id: session.id,
          username: session.username,
          namaLengkap: session.namaLengkap,
          role: session.role,
          warehouseScope: normalizeWarehouseScope(session.warehouseScope),
        }}
      />
    </>
  );
}
