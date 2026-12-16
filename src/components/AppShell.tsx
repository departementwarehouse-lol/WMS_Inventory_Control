'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { WorkspaceTabKey } from '@/components/workspace/types';

type AppUser = { id?: number; username: string; namaLengkap: string; role: string; warehouseScope?: string } | null;
type ActiveModule = 'portal' | 'overview' | 'epic' | 'gea' | 'hr-watchlist' | 'users' | 'login';

function scopeLabel(scopeRaw: string) {
  const scope = String(scopeRaw || 'ALL').toUpperCase();
  if (scope === 'EPIC') return 'CV. EPIC';
  if (scope === 'GEA') return 'PT. GEA';
  return 'ALL';
}

export default function AppShell({
  user,
  activeModule,
  pageTitle,
  pageSubtitle,
  topbarRight,
  workspaceNav,
  children,
}: {
  user: AppUser;
  activeModule: ActiveModule;
  pageTitle: string;
  pageSubtitle?: string;
  topbarRight?: ReactNode;
  workspaceNav?: {
    activeTab: WorkspaceTabKey;
    onTabChange: (tab: WorkspaceTabKey) => void;
    counts?: { activeDo?: number; openOpname?: number };
  };
  children: ReactNode;
}) {
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const isLoggedIn = !!user;
  const role = String(user?.role || '').toUpperCase();
  const scope = String(user?.warehouseScope || 'ALL').toUpperCase();
  const canEpic = !isLoggedIn || scope === 'ALL' || scope === 'EPIC';
  const canGea = !isLoggedIn || scope === 'ALL' || scope === 'GEA';
  const canOverview = !isLoggedIn || scope === 'ALL';
  const canManageUsers = isLoggedIn && ['SPV', 'SUPERVISOR', 'HOD'].includes(role);

  useEffect(() => {
    function onDocDown(e: MouseEvent) {
      if (!menuRef.current) return;
      if (!menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    document.addEventListener('mousedown', onDocDown);
    return () => document.removeEventListener('mousedown', onDocDown);
  }, []);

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

  const workspaceTabs: { key: WorkspaceTabKey; label: string; dot: string; badge?: number; badgeTone?: 'warn' | 'danger' }[] = [
    { key: 'stok', label: 'Kontrol Stok', dot: '#64748b' },
    { key: 'inbound', label: 'Inbound & QC', dot: '#0f766e' },
    { key: 'outbound', label: 'Outbound DO', dot: '#ea580c', badge: workspaceNav?.counts?.activeDo || undefined, badgeTone: 'warn' },
    { key: 'opname', label: 'Stock Opname', dot: '#7c3aed', badge: workspaceNav?.counts?.openOpname || undefined, badgeTone: 'danger' },
    { key: 'procurement', label: 'Pengajuan Order', dot: '#2563eb' },
  ];

  const soonItems = ['Master Data & Cut-Over', 'Transfer Antar Gudang', 'Pusat Laporan'];
  const moreItems = ['Import Data (CSV)', 'Export Excel/PDF', 'Template Master Data'];

  const brandName = activeModule === 'epic' ? 'CV. EPIC' : activeModule === 'gea' ? 'PT. GEA' : 'WMS Anemone';
  const brandColor = activeModule === 'epic' ? '#EA580C' : activeModule === 'gea' ? '#1D4ED8' : '#0f172a';
  const brandLogo = activeModule === 'epic' ? '/images/logo-epic.png' : activeModule === 'gea' ? '/images/logo-gea.png' : '/images/logo-anemone.png';

  const SideLink = ({ href, label, active, disabled, onClick }: { href?: string; label: string; active?: boolean; disabled?: boolean; onClick?: () => void }) => {
    const className = `wms-side-link ${active ? 'is-active' : ''} ${disabled ? 'is-disabled' : ''}`;
    const content = (
      <>
        <span className="wms-side-link-dot" style={{ background: active ? brandColor : undefined }} />
        {!collapsed && <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>}
      </>
    );
    if (disabled) return <div className={className} title={label}>{content}</div>;
    if (onClick) return <button type="button" className={className} onClick={() => { onClick(); setMobileOpen(false); }} title={label}>{content}</button>;
    return <a href={href} className={className} title={label} onClick={() => setMobileOpen(false)}>{content}</a>;
  };

  return (
    <div className="wms-shell">
      <div className={`wms-shell-overlay ${mobileOpen ? 'is-mobile-open' : ''}`} onClick={() => setMobileOpen(false)} />

      <aside className={`wms-shell-sidebar ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'is-mobile-open' : ''}`}>
        <div className="wms-side-brand">
          <div className="wms-side-brand-logo">
            <img src={brandLogo} alt={brandName} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
          </div>
          {!collapsed && (
            <div className="wms-side-brand-title">
              <div className="wms-side-brand-over">WMS INVENTORY</div>
              <div className="wms-side-brand-name" style={{ color: brandColor }}>{brandName}</div>
            </div>
          )}
        </div>

        <div className="wms-side-nav">
          <div className="wms-side-group">
            {!collapsed && <div className="wms-side-group-label">Entity Switcher</div>}
            <div style={{ display: 'grid', gap: 4 }}>
              {canEpic ? <SideLink href="/epic" label="CV. EPIC" active={activeModule === 'epic'} /> : <SideLink label="CV. EPIC (terkunci)" disabled />}
              {canGea ? <SideLink href="/gea" label="PT. GEA" active={activeModule === 'gea'} /> : <SideLink label="PT. GEA (terkunci)" disabled />}
            </div>
          </div>

          {workspaceNav && (
            <div className="wms-side-group">
              {!collapsed && <div className="wms-side-group-label">Operasional</div>}
              <div style={{ display: 'grid', gap: 4 }}>
                {workspaceTabs.map((t) => {
                  const active = workspaceNav.activeTab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      className={`wms-side-link ${active ? 'is-active' : ''}`}
                      onClick={() => { workspaceNav.onTabChange(t.key); setMobileOpen(false); }}
                      title={t.label}
                    >
                      <span className="wms-side-link-dot" style={{ background: active ? brandColor : t.dot }} />
                      {!collapsed && <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{t.label}</span>}
                      {!collapsed && typeof t.badge === 'number' && t.badge > 0 && (
                        <span className={`wms-side-link-badge ${t.badgeTone === 'danger' ? 'is-danger' : t.badgeTone === 'warn' ? 'is-warn' : ''}`}>{t.badge}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {workspaceNav && (
            <div className="wms-side-group">
              {!collapsed && <div className="wms-side-group-label">Administrasi</div>}
              <div style={{ display: 'grid', gap: 4 }}>
                {soonItems.map((label) => (
                  <div key={label} className="wms-side-link is-disabled" title={`${label} (Segera Hadir)`}>
                    <span className="wms-side-link-dot" style={{ background: '#e2e8f0' }} />
                    {!collapsed && <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>}
                    {!collapsed && <span style={{ fontSize: 9, color: '#94a3b8', fontWeight: 700 }}>Soon</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="wms-side-group">
            {!collapsed && <div className="wms-side-group-label">Lintas Modul</div>}
            <div style={{ display: 'grid', gap: 4 }}>
              <SideLink href="/" label="Portal Utama" active={activeModule === 'portal'} />
              {canOverview ? <SideLink href="/overview" label="Executive Overview" active={activeModule === 'overview'} /> : <SideLink label="Executive Overview (terkunci)" disabled />}
              <SideLink href="/hr-watchlist" label="HR Watchlist" active={activeModule === 'hr-watchlist'} />
              {canManageUsers && <SideLink href="/users" label="Kelola User" active={activeModule === 'users'} />}
            </div>
          </div>
        </div>

        <div className="wms-side-footer">
          {!collapsed && isLoggedIn && (
            <div className="wms-side-user">
              <div className="wms-side-user-name">{user?.namaLengkap || user?.username}</div>
              <div className="wms-side-user-meta">{role} · Scope {scopeLabel(scope)}</div>
            </div>
          )}
          {isLoggedIn ? (
            <button type="button" className="wms-btn" style={{ width: '100%', minHeight: 38 }} onClick={() => void handleLogout()} disabled={loggingOut} title="Logout">
              {collapsed ? '⎋' : (loggingOut ? 'Logout...' : 'Logout')}
            </button>
          ) : (
            <a href="/login" className="wms-btn wms-btn-primary" style={{ width: '100%', minHeight: 38 }} title="Login">{collapsed ? '→' : 'Login'}</a>
          )}
        </div>
      </aside>

      <div className={`wms-shell-main ${collapsed ? 'is-collapsed' : ''}`}>
        <header className="wms-shell-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <button type="button" className="wms-btn" style={{ minHeight: 34, padding: '6px 10px' }} onClick={() => { if (window.innerWidth <= 900) setMobileOpen((v) => !v); else setCollapsed((v) => !v); }} aria-label="Toggle sidebar">
              ☰
            </button>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{pageTitle}</div>
              {pageSubtitle && <div className="wms-hide-mobile" style={{ fontSize: 11, color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{pageSubtitle}</div>}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {topbarRight}
            <div ref={menuRef} style={{ position: 'relative' }}>
              <button type="button" className="wms-btn" style={{ minHeight: 34, padding: '6px 10px', fontSize: 12 }} onClick={() => setMenuOpen((v) => !v)} aria-haspopup="menu" aria-expanded={menuOpen}>
                Menu Lainnya ▾
              </button>
              {menuOpen && (
                <div role="menu" style={{ position: 'absolute', right: 0, top: 'calc(100% + 6px)', width: 260, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, boxShadow: '0 10px 24px rgba(15,23,42,0.10)', padding: 6, zIndex: 30 }}>
                  <div style={{ padding: '8px 10px', fontSize: 11, fontWeight: 700, color: '#94a3b8', textTransform: 'uppercase', letterSpacing: 0.4 }}>Aksi / Fitur</div>
                  {moreItems.map((label) => (
                    <div key={label} role="menuitem" aria-disabled="true" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 10px', borderRadius: 8, color: '#64748b', fontSize: 13 }}>
                      <span>{label}</span>
                      <span style={{ fontSize: 10, fontWeight: 700, color: '#94a3b8', background: '#f8fafc', border: '1px solid #e2e8f0', padding: '2px 6px', borderRadius: 999, whiteSpace: 'nowrap' }}>Segera Hadir</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="wms-shell-content">{children}</main>
      </div>
    </div>
  );
}
