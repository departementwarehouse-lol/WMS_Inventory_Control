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
  return 'ALL (EPIC + GEA)';
}

export default function LandingPortal({ user, denied }: { user: PortalUser; denied?: string | null }) {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const scope = String(user?.warehouseScope || 'ALL').toUpperCase();
  const isLoggedIn = !!user;
  const canEpic = !isLoggedIn || scope === 'ALL' || scope === 'EPIC';
  const canGea = !isLoggedIn || scope === 'ALL' || scope === 'GEA';
  const canOverview = !isLoggedIn || scope === 'ALL';
  const deniedMsg =
    denied === 'epic'
      ? 'Akses ke CV. EPIC dibatasi untuk akun ini.'
      : denied === 'gea'
        ? 'Akses ke PT. GEA dibatasi untuk akun ini.'
        : null;

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.refresh();
      setLoggingOut(false);
    }
  }

  function enterHref(entity: 'epic' | 'gea') {
    if (isLoggedIn) return `/${entity}`;
    const entityParam = entity === 'epic' ? 'EPIC' : 'GEA';
    return `/login?entity=${entityParam}&next=/${entity}`;
  }

  return (
    <main style={pageStyle}>
      <div style={shellStyle}>
        <header style={headerStyle}>
          <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', minWidth: 0 }}>
            <img
              src="/images/logo-anemone.png"
              alt="Logo Anemone"
              style={{ width: 64, height: 64, objectFit: 'contain', flexShrink: 0 }}
            />
            <div style={{ minWidth: 0 }}>
              <p style={eyebrowStyle}>PORTAL OPERASIONAL</p>
              <h1 style={titleStyle}>WMS Inventory Control</h1>
              <p style={subtitleStyle}>Jaringan Distribusi Anemone &middot; CV. EPIC & PT. GEA</p>
            </div>
          </div>
          <div style={headerRightStyle}>
            {isLoggedIn ? (
              <div style={userBoxStyle}>
                <div style={{ fontSize: 12, color: '#6b7280' }}>Masuk sebagai</div>
                <div style={{ fontSize: 14, fontWeight: 700, color: '#111827' }}>{user?.namaLengkap || user?.username}</div>
                <div style={{ fontSize: 12, color: '#4b5563', marginTop: 2 }}>
                  Role: <strong>{user?.role}</strong> &middot; Scope: <strong>{scopeLabel(scope)}</strong>
                </div>
                <button onClick={handleLogout} disabled={loggingOut} style={logoutBtnStyle}>
                  {loggingOut ? 'Logout...' : 'Logout'}
                </button>
              </div>
            ) : (
              <div style={userBoxStyle}>
                <div style={{ fontSize: 13, color: '#4b5563', marginBottom: 8 }}>Belum masuk ke sistem.</div>
                <a href="/login" style={primaryLinkStyle('#111827')}>Login</a>
              </div>
            )}
          </div>
        </header>

        {deniedMsg && (
          <div style={{ marginTop: 16, padding: '12px 14px', borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', color: '#92400e', fontSize: 13, fontWeight: 600 }}>
            {deniedMsg}
          </div>
        )}

        <section style={{ marginTop: 22 }}>
          <p style={sectionHintStyle}>Pilih ruang operasional gudang</p>
          <div style={cardsGridStyle}>
            <EntityCard
              color={EPIC_COLOR}
              badge="CV. EPIC"
              title="Gudang CV. EPIC"
              description="Kelola inbound, outbound, stok, opname, dan pengajuan order untuk entitas CV. EPIC."
              href={enterHref('epic')}
              allowed={canEpic}
              lockedReason="Akses Terbatas: Khusus PT. GEA"
              ctaLabel={isLoggedIn ? 'Masuk ke CV. EPIC' : 'Login untuk masuk'}
              logoSrc="/images/logo-epic.png"
              logoAlt="Logo CV. EPIC"
            />
            <EntityCard
              color={GEA_COLOR}
              badge="PT. GEA"
              title="Gudang PT. GEA"
              description="Kelola inbound, outbound, stok, opname, dan pengajuan order untuk entitas PT. GEA."
              href={enterHref('gea')}
              allowed={canGea}
              lockedReason="Akses Terbatas: Khusus CV. EPIC"
              ctaLabel={isLoggedIn ? 'Masuk ke PT. GEA' : 'Login untuk masuk'}
              logoSrc="/images/logo-gea.png"
              logoAlt="Logo PT. GEA"
            />
          </div>
        </section>

        <section style={{ marginTop: 22 }}>
          <p style={sectionHintStyle}>Akses cepat</p>
          <div style={quickGridStyle}>
            <QuickLink
              href={!isLoggedIn ? '/login?entity=OVERVIEW&next=/overview' : (canOverview ? '/overview' : '#')}
              title="Executive Overview"
              description="Ringkasan performa pengiriman lintas gudang (EPIC + GEA)."
              locked={isLoggedIn && !canOverview}
              lockedReason="Khusus akun dengan scope ALL (lintas gudang)."
            />
            <QuickLink
              href="/hr-watchlist"
              title="HR Watchlist Cabang Baru"
              description="Pemantauan cabang baru (akses publik untuk HR)."
              locked={false}
            />
          </div>
        </section>

        <footer style={footerStyle}>
          <span>WMS Inventory Control &middot; Jaringan Distribusi Anemone</span>
          <span style={{ color: '#9ca3af' }}>Akses gudang dibatasi sesuai scope akun.</span>
        </footer>
      </div>
    </main>
  );
}

function EntityCard(props: {
  color: string;
  badge: string;
  title: string;
  description: string;
  href: string;
  allowed: boolean;
  lockedReason: string;
  ctaLabel: string;
  logoSrc: string;
  logoAlt: string;
}) {
  const { color, badge, title, description, href, allowed, lockedReason, ctaLabel, logoSrc, logoAlt } = props;
  return (
    <div
      style={{
        ...cardStyle,
        borderTop: `5px solid ${color}`,
        opacity: allowed ? 1 : 0.72,
        position: 'relative',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
          <div style={{ width: 56, height: 56, borderRadius: 12, border: '1px solid #e5e7eb', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, padding: 6 }}>
            <img src={logoSrc} alt={logoAlt} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
          </div>
          <span style={badgeStyle(color)}>{badge}</span>
        </div>
        {!allowed && <span style={lockedPillStyle}>Terkunci</span>}
      </div>
      <h2 style={{ margin: '14px 0 8px', fontSize: 24, color: '#111827', lineHeight: 1.2 }}>{title}</h2>
      <p style={{ margin: 0, fontSize: 14, color: '#4b5563', lineHeight: 1.6, minHeight: 44 }}>{description}</p>

      {allowed ? (
        <a href={href} style={{ ...primaryLinkStyle(color), marginTop: 18, display: 'inline-block' }}>
          {ctaLabel}
        </a>
      ) : (
        <div style={{ marginTop: 18 }}>
          <button disabled style={{ ...primaryLinkStyle('#9ca3af'), display: 'inline-block', cursor: 'not-allowed', border: 'none' }}>
            Tidak Dapat Diakses
          </button>
          <p style={{ margin: '10px 0 0', fontSize: 12, color: '#b45309', fontWeight: 600 }}>{lockedReason}</p>
        </div>
      )}
    </div>
  );
}

function QuickLink(props: { href: string; title: string; description: string; locked: boolean; lockedReason?: string }) {
  const { href, title, description, locked, lockedReason } = props;
  const inner = (
    <div style={{ ...quickCardStyle, opacity: locked ? 0.7 : 1, cursor: locked ? 'not-allowed' : 'pointer' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 16, color: '#111827' }}>{title}</h3>
        {locked && <span style={lockedPillStyle}>Terkunci</span>}
      </div>
      <p style={{ margin: '8px 0 0', fontSize: 13, color: '#4b5563', lineHeight: 1.6 }}>{description}</p>
      {locked && lockedReason ? <p style={{ margin: '8px 0 0', fontSize: 12, color: '#b45309' }}>{lockedReason}</p> : null}
    </div>
  );
  if (locked) return inner;
  return <a href={href} style={{ textDecoration: 'none', color: 'inherit' }}>{inner}</a>;
}

const pageStyle: React.CSSProperties = {
  minHeight: '100vh',
  padding: '28px 16px 40px',
  background: 'linear-gradient(180deg, #f8fafc 0%, #f3f4f6 100%)',
};

const shellStyle: React.CSSProperties = {
  maxWidth: 1120,
  margin: '0 auto',
};

const headerStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  gap: 20,
  flexWrap: 'wrap',
  alignItems: 'flex-start',
  padding: '24px',
  background: '#ffffff',
  border: '1px solid #e5e7eb',
  borderRadius: 16,
  boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
};

const headerRightStyle: React.CSSProperties = {
  minWidth: 240,
  display: 'flex',
  justifyContent: 'flex-end',
};

const eyebrowStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 12,
  fontWeight: 800,
  letterSpacing: 0.8,
  color: '#6b7280',
};

const titleStyle: React.CSSProperties = {
  margin: '8px 0 6px',
  fontSize: 36,
  lineHeight: 1.15,
  color: '#111827',
};

const subtitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 15,
  color: '#4b5563',
};

const userBoxStyle: React.CSSProperties = {
  padding: '14px 16px',
  border: '1px solid #e5e7eb',
  borderRadius: 12,
  background: '#f9fafb',
  minWidth: 240,
};

const sectionHintStyle: React.CSSProperties = {
  margin: '0 0 10px',
  fontSize: 13,
  color: '#6b7280',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: 0.4,
};

const cardsGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
  gap: 16,
};

const quickGridStyle: React.CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
  gap: 14,
};

const cardStyle: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #e5e7eb',
  borderRadius: 16,
  padding: '22px 20px',
  boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
};

const quickCardStyle: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #e5e7eb',
  borderRadius: 14,
  padding: '18px 18px',
  boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
  minHeight: 96,
};

const footerStyle: React.CSSProperties = {
  marginTop: 22,
  padding: '14px 4px',
  display: 'flex',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
  fontSize: 12,
  color: '#6b7280',
};

function badgeStyle(color: string): React.CSSProperties {
  return {
    display: 'inline-block',
    padding: '5px 12px',
    borderRadius: 999,
    border: `1px solid ${color}`,
    color,
    background: '#fff',
    fontSize: 12,
    fontWeight: 800,
    letterSpacing: 0.2,
  };
}

const lockedPillStyle: React.CSSProperties = {
  display: 'inline-block',
  padding: '4px 10px',
  borderRadius: 999,
  background: '#fef3c7',
  color: '#92400e',
  border: '1px solid #fde68a',
  fontSize: 11,
  fontWeight: 700,
};

function primaryLinkStyle(color: string): React.CSSProperties {
  return {
    padding: '11px 16px',
    borderRadius: 10,
    background: color,
    color: '#ffffff',
    textDecoration: 'none',
    fontSize: 14,
    fontWeight: 700,
    border: `1px solid ${color}`,
  };
}

const logoutBtnStyle: React.CSSProperties = {
  marginTop: 10,
  padding: '8px 12px',
  borderRadius: 8,
  border: '1px solid #d1d5db',
  background: '#ffffff',
  color: '#374151',
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
};
