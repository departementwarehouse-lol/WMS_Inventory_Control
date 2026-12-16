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

  const overviewHref = !isLoggedIn
    ? '/login?entity=OVERVIEW&next=/overview'
    : canOverview
      ? '/overview'
      : '#';

  return (
    <main style={pageStyle}>
      <div style={shellStyle}>
        <header style={topBarStyle}>
          <div style={brandStyle}>
            <img src="/images/logo-anemone.png" alt="Logo Anemone" style={brandLogoStyle} />
            <span style={brandTextStyle}>WMS INVENTORY CONTROL</span>
          </div>
          <div>
            {isLoggedIn ? (
              <div style={userRowStyle}>
                {canManageUsers && <a href="/users" style={ghostBtnLinkStyle}>Kelola User</a>}
                <span style={userNameStyle}>{user?.namaLengkap || user?.username}</span>
                <span style={userMetaStyle}>{user?.role} · {scopeLabel(scope)}</span>
                <button onClick={handleLogout} disabled={loggingOut} style={ghostBtnStyle}>
                  {loggingOut ? 'Logout...' : 'Logout'}
                </button>
              </div>
            ) : (
              <a href="/login" style={ghostBtnLinkStyle}>Login</a>
            )}
          </div>
        </header>

        {deniedMsg && <div style={noticeStyle}>{deniedMsg}</div>}

        <section style={heroStyle}>
          <p style={heroEyebrowStyle}>SISTEM MANAJEMEN GUDANG TERPADU</p>
          <h1 style={heroTitleStyle}>Pilih Portal Operasional</h1>
          <p style={heroSubStyle}>Masuk ke ruang kerja gudang sesuai entitas Anda.</p>
        </section>

        <section style={cardsWrapStyle}>
          <div style={cardsGridStyle}>
            <EntityCard
              color={EPIC_COLOR}
              badge="CV. EPIC"
              title="Gudang CV. EPIC"
              companyName="CV. EDUKASI PRATAMA INSAN CEMERLANG"
              href={enterHref('epic')}
              allowed={canEpic}
              lockedReason="Akses terbatas untuk akun PT. GEA"
              logoSrc="/images/logo-epic.png"
              logoAlt="Logo CV. EPIC"
            />
            <EntityCard
              color={GEA_COLOR}
              badge="PT. GEA"
              title="Gudang PT. GEA"
              companyName="PT. GUDANG EDUKASI ANAK"
              href={enterHref('gea')}
              allowed={canGea}
              lockedReason="Akses terbatas untuk akun CV. EPIC"
              logoSrc="/images/logo-gea.png"
              logoAlt="Logo PT. GEA"
            />
          </div>
        </section>

        <section style={quickRowStyle}>
          {(!isLoggedIn || canOverview) ? (
            <a href={overviewHref} style={pillLinkStyle}>Executive Overview</a>
          ) : (
            <span style={pillLinkDisabledStyle} title="Khusus akun dengan scope ALL">Executive Overview</span>
          )}
          <a href="/hr-watchlist" style={pillLinkStyle}>HR Watchlist Cabang Baru</a>
        </section>

        <footer style={footerStyle}>
          <span>© {new Date().getFullYear()} Anemone</span>
          <span>WMS Inventory Control</span>
        </footer>
      </div>
    </main>
  );
}

function EntityCard(props: {
  color: string;
  badge: string;
  title: string;
  companyName: string;
  href: string;
  allowed: boolean;
  lockedReason: string;
  logoSrc: string;
  logoAlt: string;
}) {
  const { color, badge, title, companyName, href, allowed, lockedReason, logoSrc, logoAlt } = props;
  return (
    <div style={{ ...cardStyle, borderTop: `4px solid ${color}`, opacity: allowed ? 1 : 0.78 }}>
      <div style={cardTopStyle}>
        <div style={logoCircleStyle}>
          <img src={logoSrc} alt={logoAlt} style={logoImgStyle} />
        </div>
        <span style={badgeStyle(color)}>{badge}</span>
      </div>

      <h2 style={cardTitleStyle}>{title}</h2>
      <p style={companyNameStyle}>{companyName}</p>

      <div style={{ marginTop: 'auto', paddingTop: 24, width: '100%' }}>
        {allowed ? (
          <a href={href} style={primaryBtnStyle(color)}>Masuk Portal →</a>
        ) : (
          <>
            <button disabled style={disabledBtnStyle}>Portal Terkunci</button>
            <p style={lockedTextStyle}>{lockedReason}</p>
          </>
        )}
      </div>
    </div>
  );
}

const pageStyle: React.CSSProperties = {
  minHeight: '100vh',
  background: '#f7f7f8',
  padding: '20px 20px 32px',
  color: '#111827',
  fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif',
};

const shellStyle: React.CSSProperties = {
  maxWidth: 1120,
  margin: '0 auto',
  minHeight: 'calc(100vh - 52px)',
  display: 'flex',
  flexDirection: 'column',
};

const topBarStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: 16,
  flexWrap: 'wrap',
  padding: '10px 4px',
};

const brandStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 12,
};

const brandLogoStyle: React.CSSProperties = {
  width: 34,
  height: 34,
  objectFit: 'contain',
  display: 'block',
};

const brandTextStyle: React.CSSProperties = {
  fontSize: 12,
  fontWeight: 800,
  letterSpacing: 1.1,
  color: '#374151',
};

const userRowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  flexWrap: 'wrap',
};

const userNameStyle: React.CSSProperties = {
  fontSize: 13,
  fontWeight: 700,
  color: '#111827',
};

const userMetaStyle: React.CSSProperties = {
  fontSize: 12,
  color: '#6b7280',
};

const ghostBtnStyle: React.CSSProperties = {
  padding: '9px 16px',
  borderRadius: 999,
  border: '1px solid #d1d5db',
  background: '#fff',
  color: '#374151',
  fontSize: 13,
  fontWeight: 600,
  cursor: 'pointer',
};

const ghostBtnLinkStyle: React.CSSProperties = {
  ...ghostBtnStyle,
  textDecoration: 'none',
  display: 'inline-block',
};

const noticeStyle: React.CSSProperties = {
  marginTop: 18,
  padding: '12px 14px',
  borderRadius: 10,
  background: '#fffbeb',
  border: '1px solid #fde68a',
  color: '#92400e',
  fontSize: 13,
  fontWeight: 600,
  maxWidth: 820,
  width: '100%',
  alignSelf: 'center',
};

const heroStyle: React.CSSProperties = {
  textAlign: 'center',
  padding: '56px 16px 28px',
};

const heroEyebrowStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 12,
  fontWeight: 700,
  letterSpacing: 1.6,
  color: '#6b7280',
};

const heroTitleStyle: React.CSSProperties = {
  margin: '14px 0 10px',
  fontSize: 40,
  lineHeight: 1.15,
  color: '#111827',
  fontWeight: 800,
  letterSpacing: -0.4,
};

const heroSubStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 15,
  color: '#6b7280',
};

const cardsWrapStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'center',
  padding: '10px 0 8px',
};

const cardsGridStyle: React.CSSProperties = {
  width: '100%',
  maxWidth: 820,
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
  gap: 24,
};

const cardStyle: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #e5e7eb',
  borderRadius: 20,
  padding: '32px 28px 28px',
  boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  textAlign: 'center',
  minHeight: 320,
};

const cardTopStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: 14,
  marginBottom: 22,
};

const logoCircleStyle: React.CSSProperties = {
  width: 84,
  height: 84,
  borderRadius: 999,
  background: '#fafafa',
  border: '1px solid #ececec',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  padding: 14,
};

const logoImgStyle: React.CSSProperties = {
  width: '100%',
  height: '100%',
  objectFit: 'contain',
  display: 'block',
};

function badgeStyle(color: string): React.CSSProperties {
  return {
    display: 'inline-block',
    padding: '5px 12px',
    borderRadius: 999,
    background: '#fff',
    border: `1px solid ${color}33`,
    color,
    fontSize: 11,
    fontWeight: 800,
    letterSpacing: 0.4,
  };
}

const cardTitleStyle: React.CSSProperties = {
  margin: 0,
  fontSize: 28,
  lineHeight: 1.2,
  color: '#111827',
  fontWeight: 800,
  letterSpacing: -0.2,
};

const companyNameStyle: React.CSSProperties = {
  margin: '12px 0 0',
  fontSize: 12,
  lineHeight: 1.7,
  color: '#6b7280',
  letterSpacing: 0.8,
  fontWeight: 600,
  textTransform: 'uppercase',
  maxWidth: 280,
};

function primaryBtnStyle(color: string): React.CSSProperties {
  return {
    display: 'block',
    width: '100%',
    boxSizing: 'border-box',
    padding: '14px 18px',
    borderRadius: 12,
    background: color,
    color: '#ffffff',
    textDecoration: 'none',
    fontSize: 14,
    fontWeight: 700,
    border: `1px solid ${color}`,
    textAlign: 'center',
  };
}

const disabledBtnStyle: React.CSSProperties = {
  display: 'block',
  width: '100%',
  boxSizing: 'border-box',
  padding: '14px 18px',
  borderRadius: 12,
  background: '#f3f4f6',
  color: '#9ca3af',
  fontSize: 14,
  fontWeight: 700,
  border: '1px solid #e5e7eb',
  cursor: 'not-allowed',
};

const lockedTextStyle: React.CSSProperties = {
  margin: '10px 0 0',
  fontSize: 12,
  color: '#b45309',
  fontWeight: 600,
};

const quickRowStyle: React.CSSProperties = {
  marginTop: 28,
  display: 'flex',
  justifyContent: 'center',
  gap: 12,
  flexWrap: 'wrap',
};

const pillLinkStyle: React.CSSProperties = {
  display: 'inline-block',
  padding: '11px 20px',
  borderRadius: 999,
  border: '1px solid #d1d5db',
  background: '#ffffff',
  color: '#374151',
  textDecoration: 'none',
  fontSize: 13,
  fontWeight: 600,
};

const pillLinkDisabledStyle: React.CSSProperties = {
  ...pillLinkStyle,
  color: '#9ca3af',
  background: '#f9fafb',
  border: '1px solid #e5e7eb',
  cursor: 'not-allowed',
};

const footerStyle: React.CSSProperties = {
  marginTop: 'auto',
  paddingTop: 36,
  display: 'flex',
  justifyContent: 'space-between',
  gap: 12,
  flexWrap: 'wrap',
  fontSize: 12,
  color: '#9ca3af',
};
