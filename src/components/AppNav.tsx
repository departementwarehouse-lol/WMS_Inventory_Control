'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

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
}: {
  user: AppUser;
  active?: ActiveKey;
  title: string;
  subtitle?: string;
  accentColor?: string;
  logoSrc?: string;
  logoAlt?: string;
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

  return (
    <header className="wms-card" style={{ padding: 18, marginBottom: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', minWidth: 0 }}>
          <div style={{ width: 52, height: 52, borderRadius: 12, border: '1px solid #e2e8f0', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 6, flexShrink: 0 }}>
            <img src={logoSrc} alt={logoAlt} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
          </div>
          <div style={{ minWidth: 0 }}>
            <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: '#64748b', letterSpacing: 0.5 }}>WMS INVENTORY CONTROL</p>
            <h1 style={{ margin: '4px 0 4px', fontSize: 28, lineHeight: 1.2, color: accentColor || '#0f172a' }}>{title}</h1>
            {subtitle ? <p style={{ margin: 0, fontSize: 13, color: '#475569' }}>{subtitle}</p> : null}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          {isLoggedIn ? (
            <>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: '#0f172a' }}>{user?.namaLengkap || user?.username}</div>
                <div style={{ fontSize: 12, color: '#64748b' }}>{role} · Scope {scopeLabel(scope)}</div>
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
        <a href="/" className={`wms-nav-link ${active === 'portal' ? 'wms-nav-link-active' : ''}`}>Portal Utama</a>

        {canOverview ? (
          <a href="/overview" className={`wms-nav-link ${active === 'overview' ? 'wms-nav-link-active' : ''}`}>Executive Overview</a>
        ) : (
          <span className="wms-nav-link wms-nav-link-disabled" title="Akses terbatas (khusus scope ALL)">Executive Overview</span>
        )}

        {canEpic ? (
          <a href="/epic" className={`wms-nav-link ${active === 'epic' ? 'wms-nav-link-active' : ''}`} style={active === 'epic' ? { borderColor: '#EA580C', color: '#EA580C' } : undefined}>CV. EPIC</a>
        ) : (
          <span className="wms-nav-link wms-nav-link-disabled" title="Akses terbatas: khusus PT. GEA">CV. EPIC</span>
        )}

        {canGea ? (
          <a href="/gea" className={`wms-nav-link ${active === 'gea' ? 'wms-nav-link-active' : ''}`} style={active === 'gea' ? { borderColor: '#1D4ED8', color: '#1D4ED8' } : undefined}>PT. GEA</a>
        ) : (
          <span className="wms-nav-link wms-nav-link-disabled" title="Akses terbatas: khusus CV. EPIC">PT. GEA</span>
        )}

        <a href="/hr-watchlist" className={`wms-nav-link ${active === 'hr-watchlist' ? 'wms-nav-link-active' : ''}`}>HR Watchlist</a>

        {canManageUsers && (
          <a href="/users" className={`wms-nav-link ${active === 'users' ? 'wms-nav-link-active' : ''}`}>Kelola User</a>
        )}
      </nav>
    </header>
  );
}
