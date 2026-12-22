'use client';

import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';

type AppUser = {
  username: string;
  namaLengkap: string;
  role: string;
  warehouseScope?: string;
} | null;

type ActiveKey = 'portal' | 'overview' | 'epic' | 'gea' | 'hr-watchlist' | 'users' | 'login' | null;

function scopeLabel(scopeRaw: string) {
  const scope = String(scopeRaw || 'ALL').toUpperCase();
  if (scope === 'EPIC') return 'CV. EPIC';
  if (scope === 'GEA') return 'PT. GEA';
  return 'ALL';
}

export default function AppNav({
  user,
  active,
  title,
  subtitle,
  accentColor,
  logoSrc = '/images/logo-anemone.png',
  logoAlt = 'Logo Anemone',
  variant = 'default',
  rightActions,
}: {
  user: AppUser;
  active?: ActiveKey;
  title: string;
  subtitle?: string;
  accentColor?: string;
  logoSrc?: string;
  logoAlt?: string;
  variant?: 'default' | 'compact';
  rightActions?: ReactNode;
}) {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);

  const isLoggedIn = !!user;
  const role = String(user?.role || '').toUpperCase();
  const scope = String(user?.warehouseScope || 'ALL').toUpperCase();
  const canEpic = !isLoggedIn || scope === 'ALL' || scope === 'EPIC';
  const canGea = !isLoggedIn || scope === 'ALL' || scope === 'GEA';
  const canOverview = !isLoggedIn || scope === 'ALL';
  const canManageUsers = isLoggedIn && ['SPV', 'SUPERVISOR', 'HOD'].includes(role);

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      router.replace('/');
      router.refresh();
      setLoggingOut(false);
    }
  }

  const navLinks = (
    <>
      <a href="/" className={variant === 'compact' ? 'wms-topnav-link' : `wms-nav-link ${active === 'portal' ? 'wms-nav-link-active' : ''}`}>Portal</a>
      {canOverview ? (
        <a href="/overview" className={variant === 'compact' ? 'wms-topnav-link' : `wms-nav-link ${active === 'overview' ? 'wms-nav-link-active' : ''}`}>Overview</a>
      ) : (
        <span className={variant === 'compact' ? 'wms-topnav-link wms-topnav-link-disabled' : 'wms-nav-link wms-nav-link-disabled'} title="Akses terbatas (khusus scope ALL)">Overview</span>
      )}
      {canEpic ? (
        <a href="/epic" className={variant === 'compact' ? 'wms-topnav-link' : `wms-nav-link ${active === 'epic' ? 'wms-nav-link-active' : ''}`} style={active === 'epic' ? { color: '#EA3A15', fontWeight: 700 } : undefined}>CV. EPIC</a>
      ) : (
        <span className={variant === 'compact' ? 'wms-topnav-link wms-topnav-link-disabled' : 'wms-nav-link wms-nav-link-disabled'} title="Akses terbatas: khusus PT. GEA">CV. EPIC</span>
      )}
      {canGea ? (
        <a href="/gea" className={variant === 'compact' ? 'wms-topnav-link' : `wms-nav-link ${active === 'gea' ? 'wms-nav-link-active' : ''}`} style={active === 'gea' ? { color: '#0B419C', fontWeight: 700 } : undefined}>PT. GEA</a>
      ) : (
        <span className={variant === 'compact' ? 'wms-topnav-link wms-topnav-link-disabled' : 'wms-nav-link wms-nav-link-disabled'} title="Akses terbatas: khusus CV. EPIC">PT. GEA</span>
      )}
      <a href="/hr-watchlist" className={variant === 'compact' ? 'wms-topnav-link' : `wms-nav-link ${active === 'hr-watchlist' ? 'wms-nav-link-active' : ''}`}>HR Watchlist</a>
      {canManageUsers && (
        <a href="/users" className={variant === 'compact' ? 'wms-topnav-link' : `wms-nav-link ${active === 'users' ? 'wms-nav-link-active' : ''}`}>Kelola User</a>
      )}
    </>
  );

  if (variant === 'compact') {
    return (
      <header
        style={{
          background: 'var(--surface)',
          border: '1px solid var(--border-subtle)',
          borderRadius: 14,
          padding: '10px 14px',
          marginBottom: 12,
          boxShadow: '0 1px 2px rgba(15,23,42,0.03)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
              <div style={{ width: 34, height: 34, borderRadius: 10, border: '1px solid var(--border-subtle)', background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 4, flexShrink: 0 }}>
                <img src={logoSrc} alt={logoAlt} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 10, fontWeight: 800, color: 'var(--text-subtle)', letterSpacing: 0.6, lineHeight: 1.2 }}>WMS</div>
                <div style={{ fontSize: 15, fontWeight: 800, color: accentColor || 'var(--text-main)', lineHeight: 1.2, whiteSpace: 'nowrap' }}>{title}</div>
              </div>
            </div>
            <div style={{ width: 1, height: 22, background: 'var(--border-subtle)', flexShrink: 0 }} />
            <nav aria-label="Navigasi utama" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {navLinks}
            </nav>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginLeft: 'auto' }}>
            {rightActions}
            {isLoggedIn ? (
              <>
                <div style={{ lineHeight: 1.2, textAlign: 'right' }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-main)' }}>{user?.namaLengkap || user?.username}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{role} · {scopeLabel(scope)}</div>
                </div>
                <button type="button" className="wms-btn" style={{ minHeight: 36, padding: '7px 12px' }} onClick={() => void handleLogout()} disabled={loggingOut}>
                  {loggingOut ? '...' : 'Logout'}
                </button>
              </>
            ) : (
              <a href="/login" className="wms-btn wms-btn-primary" style={{ minHeight: 36, padding: '7px 12px' }}>Login</a>
            )}
          </div>
        </div>
      </header>
    );
  }

  return (
    <header className="wms-card" style={{ padding: 18, marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', minWidth: 0 }}>
          <div style={{ width: 52, height: 52, borderRadius: 12, border: '1px solid var(--border-subtle)', background: 'var(--surface)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 6, flexShrink: 0 }}>
            <img src={logoSrc} alt={logoAlt} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
          </div>
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: 'var(--text-subtle)', letterSpacing: 0.5 }}>WMS INVENTORY CONTROL</p>
            <h1 style={{ margin: '4px 0 4px', fontSize: 28, lineHeight: 1.2, color: accentColor || 'var(--text-main)' }}>{title}</h1>
            {subtitle ? <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>{subtitle}</p> : null}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          {isLoggedIn ? (
            <>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)' }}>{user?.namaLengkap || user?.username}</div>
                <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>{role} · Scope {scopeLabel(scope)}</div>
              </div>
              <button type="button" className="wms-btn" onClick={() => void handleLogout()} disabled={loggingOut}>
                {loggingOut ? 'Logout...' : 'Logout'}
              </button>
            </>
          ) : (
            <a href="/login" className="wms-btn wms-btn-primary">Login</a>
          )}
        </div>
      </div>

      <nav className="wms-nav" style={{ marginTop: 14 }} aria-label="Navigasi utama">
        {navLinks}
      </nav>
    </header>
  );
}
