'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

type PortalUser = {
  id: number;
  username: string;
  namaLengkap: string;
  role: string;
  warehouseScope: 'EPIC' | 'GEA' | 'ALL' | string;
} | null;

const EPIC_COLOR = '#EA580C';
const GEA_COLOR = '#1D4ED8';

function scopeLabel(scope: string) {
  if (scope === 'EPIC') return 'CV. EPIC';
  if (scope === 'GEA') return 'PT. GEA';
  return 'ALL';
}

export default function LandingPortal({ user, denied }: { user: PortalUser; denied?: string | null }) {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const scope = String(user?.warehouseScope || 'ALL').toUpperCase();
  const isLoggedIn = !!user;
  const canEpic = !isLoggedIn || scope === 'ALL' || scope === 'EPIC';
  const canGea = !isLoggedIn || scope === 'ALL' || scope === 'GEA';
  const canOverview = !isLoggedIn || scope === 'ALL';
  const canManageUsers = isLoggedIn && ['SPV', 'SUPERVISOR', 'HOD'].includes(String(user?.role || '').toUpperCase());
  const deniedMsg =
    denied === 'epic' ? 'Akses ke CV. EPIC dibatasi untuk akun ini.'
      : denied === 'gea' ? 'Akses ke PT. GEA dibatasi untuk akun ini.'
      : null;

  async function handleLogout() {
    setLoggingOut(true);
    try { await fetch('/api/auth/logout', { method: 'POST' }); }
    finally { router.refresh(); setLoggingOut(false); }
  }

  function enterHref(entity: 'epic' | 'gea') {
    if (isLoggedIn) return `/${entity}`;
    const entityParam = entity === 'epic' ? 'EPIC' : 'GEA';
    return `/login?entity=${entityParam}&next=/${entity}`;
  }

  const overviewHref = !isLoggedIn ? '/login?entity=OVERVIEW&next=/overview' : canOverview ? '/overview' : '#';

  return (
    <main style={{ minHeight: '100vh', background: '#F4F6F9', padding: '28px 20px 36px', color: '#1F2937', fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif' }}>
      <div style={{ maxWidth: 1160, margin: '0 auto', minHeight: 'calc(100vh - 64px)', display: 'flex', flexDirection: 'column' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', padding: '4px 2px 20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 42, height: 42, borderRadius: 14, background: '#fff', border: '1px solid rgba(226,232,240,0.75)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 7, boxShadow: '0 2px 8px rgba(15,23,42,0.04)' }}>
              <img src="/images/logo-anemone.png" alt="Logo Anemone" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
            </div>
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.1, color: '#7B8794' }}>WMS INVENTORY CONTROL</div>
              <div style={{ fontSize: 13, color: '#94A3B8', marginTop: 3 }}>Portal Operasional Gudang</div>
            </div>
          </div>
          <div>
            {isLoggedIn ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#1F2937' }}>{user?.namaLengkap || user?.username}</div>
                  <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>{user?.role} · {scopeLabel(scope)}</div>
                </div>
                <button onClick={() => void handleLogout()} disabled={loggingOut} className="wms-btn" style={{ minHeight: 40, borderRadius: 12 }}>
                  {loggingOut ? 'Logout...' : 'Logout'}
                </button>
              </div>
            ) : (
              <a href="/login" className="wms-btn wms-btn-primary" style={{ minHeight: 40, borderRadius: 12, padding: '10px 18px' }}>Login</a>
            )}
          </div>
        </header>

        {deniedMsg && <div style={{ marginBottom: 18, padding: '12px 16px', borderRadius: 14, background: '#FFF9EE', color: '#92400E', fontSize: 13, fontWeight: 600, boxShadow: '0 1px 2px rgba(15,23,42,0.03)' }}>{deniedMsg}</div>}

        <section style={{ padding: '24px 0 20px' }}>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: 1.4, color: '#7B8794' }}>SISTEM MANAJEMEN GUDANG TERPADU</p>
          <h1 style={{ margin: '10px 0 10px', fontSize: 40, lineHeight: 1.15, color: '#2F343A', fontWeight: 800, letterSpacing: -0.8 }}>Pilih Portal Operasional</h1>
          <p style={{ margin: 0, fontSize: 15, color: '#64748B', maxWidth: 640, lineHeight: 1.7 }}>Masuk ke ruang kerja gudang sesuai entitas dan hak akses akun Anda.</p>
        </section>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20, alignItems: 'stretch' }}>
          {canEpic && <EntityCard color={EPIC_COLOR} soft="#FBF1EC" badge="CV. EPIC" title="Gudang CV. EPIC" companyName="CV. EDUKASI PRATAMA INSAN CEMERLANG" href={enterHref('epic')} logoSrc="/images/logo-epic.png" logoAlt="Logo CV. EPIC" />}
          {canGea && <EntityCard color={GEA_COLOR} soft="#EEF3FA" badge="PT. GEA" title="Gudang PT. GEA" companyName="PT. GUDANG EDUKASI ANAK" href={enterHref('gea')} logoSrc="/images/logo-gea.png" logoAlt="Logo PT. GEA" />}
        </section>

        {(canOverview || canManageUsers) && (
          <section style={{ marginTop: 22, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
            {canOverview && <QuickCard title="Executive Overview" desc="Pantau ringkasan lintas gudang & performa pengiriman." href={overviewHref} />}
            {canManageUsers && <QuickCard title="HR Watchlist Cabang Baru" desc="Pantau outlet/cabang baru dalam masa pemantauan HR." href="/hr-watchlist" />}
            {canManageUsers && <QuickCard title="Kelola User" desc="Tambah, ubah role, dan atur akses gudang pengguna." href="/users" />}
          </section>
        )}

        <footer style={{ marginTop: 'auto', paddingTop: 34, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', fontSize: 12, color: '#94A3B8' }}>
          <span>© {new Date().getFullYear()} Anemone</span>
          <span>WMS Inventory Control</span>
        </footer>
      </div>
    </main>
  );
}

function EntityCard(props: { color: string; soft: string; badge: string; title: string; companyName: string; href: string; logoSrc: string; logoAlt: string }) {
  const { color, soft, badge, title, companyName, href, logoSrc, logoAlt } = props;
  return (
    <a href={href} className="wms-float-card" style={{ padding: 26, display: 'flex', flexDirection: 'column', minHeight: 300, position: 'relative', overflow: 'hidden', textDecoration: 'none', color: 'inherit' }}>
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4, background: `linear-gradient(90deg, ${color}, ${color}99)` }} />
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, marginBottom: 24 }}>
        <div style={{ width: 74, height: 74, borderRadius: 18, background: soft, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
          <img src={logoSrc} alt={logoAlt} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
        </div>
        <span style={{ display: 'inline-block', padding: '6px 12px', borderRadius: 999, background: soft, color, fontSize: 11, fontWeight: 800, letterSpacing: 0.4 }}>{badge}</span>
      </div>
      <h2 style={{ margin: 0, fontSize: 30, lineHeight: 1.2, color: '#2F343A', fontWeight: 800, letterSpacing: -0.4 }}>{title}</h2>
      <p style={{ margin: '10px 0 0', fontSize: 12, lineHeight: 1.75, color: '#7B8794', letterSpacing: 0.8, fontWeight: 600, textTransform: 'uppercase', maxWidth: 340 }}>{companyName}</p>
      <div style={{ marginTop: 'auto', paddingTop: 26 }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '100%', boxSizing: 'border-box', padding: '13px 18px', borderRadius: 12, background: color, color: '#fff', fontSize: 14, fontWeight: 700, boxShadow: '0 4px 12px rgba(15,23,42,0.06)' }}>Masuk Portal →</span>
      </div>
    </a>
  );
}

function QuickCard({ title, desc, href }: { title: string; desc: string; href: string }) {
  return (
    <a href={href} className="wms-float-card" style={{ padding: 20, textDecoration: 'none', display: 'block', minHeight: 100, color: 'inherit' }}>
      <div style={{ fontSize: 15, fontWeight: 700, color: '#2F343A' }}>{title}</div>
      <div style={{ marginTop: 7, fontSize: 13, color: '#64748B', lineHeight: 1.7 }}>{desc}</div>
    </a>
  );
}
