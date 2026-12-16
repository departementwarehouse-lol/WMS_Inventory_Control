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
    <main style={{ minHeight: '100vh', background: '#F1F5F9', padding: '24px 20px 32px', color: '#0F172A', fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif' }}>
      <div style={{ maxWidth: 1120, margin: '0 auto', minHeight: 'calc(100vh - 56px)', display: 'flex', flexDirection: 'column' }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap', padding: '6px 2px 18px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 12, background: '#fff', border: '1px solid #E2E8F0', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 6, boxShadow: '0 1px 2px rgba(15,23,42,0.04)' }}>
              <img src="/images/logo-anemone.png" alt="Logo Anemone" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
            </div>
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, letterSpacing: 1.1, color: '#64748B' }}>WMS INVENTORY CONTROL</div>
              <div style={{ fontSize: 13, color: '#94A3B8', marginTop: 2 }}>Portal Operasional Gudang</div>
            </div>
          </div>
          <div>
            {isLoggedIn ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: '#0F172A' }}>{user?.namaLengkap || user?.username}</div>
                  <div style={{ fontSize: 12, color: '#64748B' }}>{user?.role} · {scopeLabel(scope)}</div>
                </div>
                <button onClick={() => void handleLogout()} disabled={loggingOut} className="wms-btn" style={{ minHeight: 38 }}>
                  {loggingOut ? 'Logout...' : 'Logout'}
                </button>
              </div>
            ) : (
              <a href="/login" className="wms-btn wms-btn-primary" style={{ minHeight: 38 }}>Login</a>
            )}
          </div>
        </header>

        {deniedMsg && <div style={{ marginBottom: 16, padding: '12px 14px', borderRadius: 12, background: '#FFFBEB', border: '1px solid #FDE68A', color: '#92400E', fontSize: 13, fontWeight: 600 }}>{deniedMsg}</div>}

        <section style={{ padding: '28px 0 18px' }}>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: 1.4, color: '#64748B' }}>SISTEM MANAJEMEN GUDANG TERPADU</p>
          <h1 style={{ margin: '10px 0 8px', fontSize: 40, lineHeight: 1.15, color: '#0F172A', fontWeight: 800, letterSpacing: -0.4 }}>Pilih Portal Operasional</h1>
          <p style={{ margin: 0, fontSize: 15, color: '#64748B', maxWidth: 620 }}>Masuk ke ruang kerja gudang sesuai entitas dan hak akses akun Anda.</p>
        </section>

        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20, alignItems: 'stretch' }}>
          {canEpic && <EntityCard color={EPIC_COLOR} soft="#FFF7ED" badge="CV. EPIC" title="Gudang CV. EPIC" companyName="CV. EDUKASI PRATAMA INSAN CEMERLANG" href={enterHref('epic')} allowed={canEpic} lockedReason="Akses terbatas untuk akun PT. GEA" logoSrc="/images/logo-epic.png" logoAlt="Logo CV. EPIC" />}
          {canGea && <EntityCard color={GEA_COLOR} soft="#EFF6FF" badge="PT. GEA" title="Gudang PT. GEA" companyName="PT. GUDANG EDUKASI ANAK" href={enterHref('gea')} allowed={canGea} lockedReason="Akses terbatas untuk akun CV. EPIC" logoSrc="/images/logo-gea.png" logoAlt="Logo PT. GEA" />}
        </section>

        {(canOverview || canManageUsers) && (
          <section style={{ marginTop: 20, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 14 }}>
            {canOverview && <QuickCard title="Executive Overview" desc="Pantau ringkasan lintas gudang & performa pengiriman." href={overviewHref} />}
            {canManageUsers && <QuickCard title="HR Watchlist Cabang Baru" desc="Pantau outlet/cabang baru dalam masa pemantauan HR." href="/hr-watchlist" />}
            {canManageUsers && <QuickCard title="Kelola User" desc="Tambah, ubah role, dan atur akses gudang pengguna." href="/users" />}
          </section>
        )}

        <footer style={{ marginTop: 'auto', paddingTop: 32, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', fontSize: 12, color: '#94A3B8' }}>
          <span>© {new Date().getFullYear()} Anemone</span>
          <span>WMS Inventory Control</span>
        </footer>
      </div>
    </main>
  );
}

function EntityCard(props: { color: string; soft: string; badge: string; title: string; companyName: string; href: string; allowed: boolean; lockedReason: string; logoSrc: string; logoAlt: string }) {
  const { color, soft, badge, title, companyName, href, allowed, lockedReason, logoSrc, logoAlt } = props;
  return (
    <div style={{ background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 14, padding: 24, boxShadow: '0 1px 2px rgba(15,23,42,0.04)', display: 'flex', flexDirection: 'column', minHeight: 300, position: 'relative', overflow: 'hidden', opacity: allowed ? 1 : 0.82 }}>
      <div style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 4, background: color }} />
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, marginBottom: 22 }}>
        <div style={{ width: 72, height: 72, borderRadius: 16, background: soft, border: `1px solid ${color}22`, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
          <img src={logoSrc} alt={logoAlt} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
        </div>
        <span style={{ display: 'inline-block', padding: '5px 10px', borderRadius: 999, background: soft, border: `1px solid ${color}22`, color, fontSize: 11, fontWeight: 800, letterSpacing: 0.4 }}>{badge}</span>
      </div>
      <h2 style={{ margin: 0, fontSize: 30, lineHeight: 1.2, color: '#0F172A', fontWeight: 800, letterSpacing: -0.3 }}>{title}</h2>
      <p style={{ margin: '10px 0 0', fontSize: 12, lineHeight: 1.7, color: '#64748B', letterSpacing: 0.7, fontWeight: 600, textTransform: 'uppercase', maxWidth: 320 }}>{companyName}</p>
      <div style={{ marginTop: 'auto', paddingTop: 24 }}>
        {allowed ? (
          <a href={href} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '100%', boxSizing: 'border-box', padding: '13px 18px', borderRadius: 10, background: color, color: '#fff', textDecoration: 'none', fontSize: 14, fontWeight: 700, border: `1px solid ${color}` }}>Masuk Portal →</a>
        ) : (
          <>
            <button disabled style={{ display: 'block', width: '100%', padding: '13px 18px', borderRadius: 10, background: '#F8FAFC', color: '#94A3B8', fontSize: 14, fontWeight: 700, border: '1px solid #E2E8F0', cursor: 'not-allowed' }}>Portal Terkunci</button>
            <p style={{ margin: '10px 0 0', fontSize: 12, color: '#B45309', fontWeight: 600 }}>{lockedReason}</p>
          </>
        )}
      </div>
    </div>
  );
}

function QuickCard({ title, desc, href, disabled, disabledNote }: { title: string; desc: string; href: string; disabled?: boolean; disabledNote?: string }) {
  const content = (
    <>
      <div style={{ fontSize: 15, fontWeight: 700, color: disabled ? '#94A3B8' : '#0F172A' }}>{title}</div>
      <div style={{ marginTop: 6, fontSize: 13, color: '#64748B', lineHeight: 1.6 }}>{desc}</div>
      {disabled && disabledNote && <div style={{ marginTop: 8, fontSize: 11, color: '#B45309', fontWeight: 600 }}>{disabledNote}</div>}
    </>
  );
  const style: React.CSSProperties = { background: '#FFFFFF', border: '1px solid #E2E8F0', borderRadius: 14, padding: 18, boxShadow: '0 1px 2px rgba(15,23,42,0.04)', textDecoration: 'none', display: 'block', minHeight: 96 };
  if (disabled) return <div style={{ ...style, background: '#F8FAFC', color: '#94A3B8' }}>{content}</div>;
  return <a href={href} style={style}>{content}</a>;
}
