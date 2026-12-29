'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { WorkspaceTabKey } from '@/components/workspace/types';

type AppUser = { id?: number; username: string; namaLengkap: string; role: string; warehouseScope?: string } | null;
type ActiveModule = 'portal' | 'overview' | 'epic' | 'gea' | 'hr-watchlist' | 'users' | 'login' | 'dashboard-so';

function scopeLabel(scopeRaw: string) {
  const scope = String(scopeRaw || 'ALL').toUpperCase();
  if (scope === 'EPIC') return 'CV. EPIC';
  if (scope === 'GEA') return 'PT. GEA';
  return 'ALL';
}

function userInitials(name: string) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

type IconName = 'layers' | 'inbox' | 'truck' | 'clipboard-check' | 'file-text' | 'database' | 'arrows-lr' | 'report' | 'grid' | 'bar-chart' | 'user-check' | 'users';

function Icon({ name }: { name: IconName }) {
  const common = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (name) {
    case 'layers':
      return <svg {...common}><path d="m12 3 8 4-8 4-8-4 8-4Z" /><path d="m4 11 8 4 8-4" /><path d="m4 15 8 4 8-4" /></svg>;
    case 'inbox':
      return <svg {...common}><path d="M4 4h16v12h-5l-1 3h-4l-1-3H4V4Z" /><path d="M12 7v5" /><path d="m9 10 3 3 3-3" /></svg>;
    case 'truck':
      return <svg {...common}><path d="M3 7h11v8H3z" /><path d="M14 10h4l3 3v2h-7v-5Z" /><circle cx="8" cy="18" r="2" /><circle cx="18" cy="18" r="2" /></svg>;
    case 'clipboard-check':
      return <svg {...common}><path d="M9 4h6l1 2h2v14H6V6h2l1-2Z" /><path d="m9 13 2 2 4-5" /></svg>;
    case 'file-text':
      return <svg {...common}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" /><path d="M14 3v5h5" /><path d="M9 13h6M9 17h6" /></svg>;
    case 'database':
      return <svg {...common}><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6" /><path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" /></svg>;
    case 'arrows-lr':
      return <svg {...common}><path d="M7 7 3 12l4 5" /><path d="M3 12h18" /><path d="m17 7 4 5-4 5" /></svg>;
    case 'report':
      return <svg {...common}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" /><path d="M8 17v-3" /><path d="M12 17v-6" /><path d="M16 17v-2" /></svg>;
    case 'grid':
      return <svg {...common}><rect x="3" y="3" width="7" height="7" rx="1.2" /><rect x="14" y="3" width="7" height="7" rx="1.2" /><rect x="3" y="14" width="7" height="7" rx="1.2" /><rect x="14" y="14" width="7" height="7" rx="1.2" /></svg>;
    case 'bar-chart':
      return <svg {...common}><path d="M4 20h16" /><path d="M7 16V9" /><path d="M12 20V5" /><path d="M17 20v-7" /></svg>;
    case 'user-check':
      return <svg {...common}><path d="M16 20v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1" /><circle cx="9.5" cy="7.5" r="3" /><path d="m16 11 2 2 4-4" /></svg>;
    case 'users':
      return <svg {...common}><path d="M16 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1" /><circle cx="9" cy="7" r="3" /><path d="M22 20v-1a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
  }
}

function readInitialDarkMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const mode = window.localStorage.getItem('wms.color.mode');
    if (mode === 'dark') return true;
    if (mode === 'light') return false;
    // migrate from old key
    return window.localStorage.getItem('wms.sidebar.dark') === '1';
  } catch {
    return false;
  }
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
    counts?: { activeDo?: number; openOpname?: number; pendingQc?: number };
  };
  children: ReactNode;
}) {
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const isLoggedIn = !!user;
  const role = String(user?.role || '').toUpperCase();
  const scope = String(user?.warehouseScope || 'ALL').toUpperCase();
  const canEpic = !isLoggedIn || scope === 'ALL' || scope === 'EPIC';
  const canGea = !isLoggedIn || scope === 'ALL' || scope === 'GEA';
  const canOverview = !isLoggedIn || scope === 'ALL';
  const canManageUsers = isLoggedIn && ['SPV', 'SUPERVISOR', 'HOD', 'SUPER_ADMIN'].includes(role);
  const canViewSoResults = isLoggedIn && ['SPV', 'SUPERVISOR', 'HOD'].includes(role);

  useEffect(() => {
    function onDocDown(e: MouseEvent) {
      if (!menuRef.current) return;
      if (!menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', onDocDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    setDarkMode(readInitialDarkMode());
  }, []);

  useEffect(() => {
    const mode = darkMode ? 'dark' : 'light';
    try {
      window.localStorage.setItem('wms.color.mode', mode);
      // keep old key in sync for older builds/tabs
      window.localStorage.setItem('wms.sidebar.dark', darkMode ? '1' : '0');
    } catch {
      /* ignore */
    }
    document.documentElement.setAttribute('data-color-mode', mode);
  }, [darkMode]);

  useEffect(() => {
    return () => {
      // leave attribute as-is on unmount; next shell will set it
    };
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

  const workspaceTabs: { key: WorkspaceTabKey; label: string; icon: IconName; badge?: number; badgeTone?: 'warn' | 'danger'; roles?: string[] }[] = [
    { key: 'dashboard', label: 'Dashboard Gudang', icon: 'bar-chart' },
    { key: 'stok', label: 'Kontrol Stok', icon: 'layers' },
    { key: 'inbound', label: 'Inbound & QC', icon: 'inbox', badge: workspaceNav?.counts?.pendingQc && workspaceNav.counts.pendingQc > 0 ? workspaceNav.counts.pendingQc : undefined, badgeTone: 'warn' },
    { key: 'outbound', label: 'Outbound DO', icon: 'truck', badge: workspaceNav?.counts?.activeDo || undefined, badgeTone: 'warn' },
    { key: 'opname', label: 'Stock Opname', icon: 'clipboard-check', badge: workspaceNav?.counts?.openOpname || undefined, badgeTone: 'danger' },
    { key: 'procurement', label: 'Pengajuan Order', icon: 'file-text' },
    { key: 'reports', label: 'Laporan', icon: 'report' },
    { key: 'fat', label: 'FAT / Akuntansi', icon: 'database', roles: ['FINANCE', 'ACCOUNTING', 'TAX', 'SPV', 'SUPERVISOR', 'HOD', 'SUPER_ADMIN'] },
  ];

  // Menu placeholder "Segera Hadir" disembunyikan sementara sampai modul siap.

  const brandName = activeModule === 'epic' ? 'CV. EPIC' : activeModule === 'gea' ? 'PT. GEA' : 'WMS Anemone';
  const brandColor = activeModule === 'epic' ? 'var(--epic-primary)' : activeModule === 'gea' ? 'var(--gea-primary)' : 'var(--brand-primary)';
  const brandLogo = activeModule === 'epic' ? '/images/logo-epic.png' : activeModule === 'gea' ? '/images/logo-gea.png' : '/images/logo-anemone.png';
  const themedSidebar = activeModule === 'epic' || activeModule === 'gea';
  const sidebarActiveFg = themedSidebar ? 'var(--sidebar-active-fg)' : 'var(--brand-primary)';
  const activeBg = themedSidebar ? '#FFFFFF' : 'var(--brand-soft)';
  const activeBorder = 'transparent';

  const SideLink = ({ href, label, active, disabled, icon }: { href?: string; label: string; active?: boolean; disabled?: boolean; icon: IconName }) => {
    const className = `wms-side-link ${active ? 'is-active' : ''} ${disabled ? 'is-disabled' : ''}`;
    const style = active ? { color: sidebarActiveFg, background: activeBg, borderColor: activeBorder } : undefined;
    const content = (
      <>
        <span className="wms-side-link-icon" style={{ color: active ? sidebarActiveFg : undefined }}><Icon name={icon} /></span>
        {!collapsed && <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>}
      </>
    );
    if (disabled) return <div className={className} style={style} title={label}>{content}</div>;
    if (href) return <a href={href} className={className} style={style} title={label} onClick={() => setMobileOpen(false)}>{content}</a>;
    return <button type="button" className={className} style={style} title={label}>{content}</button>;
  };

  const theme = activeModule === 'epic' ? 'epic' : activeModule === 'gea' ? 'gea' : 'anemone';
  const colorMode = darkMode ? 'dark' : 'light';
  return (
    <div className="wms-shell" data-entity-theme={theme} data-color-mode={colorMode}>
      <div className={`wms-shell-overlay ${mobileOpen ? 'is-mobile-open' : ''}`} onClick={() => setMobileOpen(false)} />

      <aside className={`wms-shell-sidebar ${collapsed ? 'is-collapsed' : ''} ${mobileOpen ? 'is-mobile-open' : ''} ${darkMode ? 'is-dark' : ''}`}>
        <div className="wms-side-brand">
          <div className="wms-side-brand-logo">
            <img src={brandLogo} alt={brandName} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
          </div>
          {!collapsed && (
            <div className="wms-side-brand-title">
              <div className="wms-side-brand-over">WMS INVENTORY</div>
              <div className="wms-side-brand-name" style={{ color: themedSidebar ? '#FFFFFF' : brandColor }}>{brandName}</div>
            </div>
          )}
        </div>

        <div className="wms-side-nav">
          {workspaceNav && (
            <div className="wms-side-group">
              {!collapsed && <div className="wms-side-group-label">Operasional</div>}
              <div style={{ display: 'grid', gap: 4 }}>
                {workspaceTabs.filter((t) => !t.roles || t.roles.includes(role)).map((t) => {
                  const active = workspaceNav.activeTab === t.key;
                  return (
                    <button
                      key={t.key}
                      type="button"
                      className={`wms-side-link ${active ? 'is-active' : ''}`}
                      onClick={() => { workspaceNav.onTabChange(t.key); setMobileOpen(false); }}
                      title={t.label}
                      style={active ? { color: sidebarActiveFg, background: activeBg, borderColor: activeBorder } : undefined}
                    >
                      <span className="wms-side-link-icon" style={{ color: active ? sidebarActiveFg : undefined }}><Icon name={t.icon} /></span>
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

          <div className="wms-side-group">
            {!collapsed && <div className="wms-side-group-label">Lintas Modul</div>}
            <div style={{ display: 'grid', gap: 4 }}>
              <SideLink href="/" label="Portal Utama" active={activeModule === 'portal'} icon="grid" />
              {canOverview && <SideLink href="/overview" label="Executive Overview" active={activeModule === 'overview'} icon="bar-chart" />}
              {canViewSoResults && <SideLink href="/dashboard-so" label="Monitoring SO" active={activeModule === 'dashboard-so'} icon="clipboard-check" />}
              {canManageUsers && <SideLink href="/hr-watchlist" label="HR Watchlist" active={activeModule === 'hr-watchlist'} icon="user-check" />}
              {canManageUsers && <SideLink href="/users" label="Kelola User" active={activeModule === 'users'} icon="users" />}
            </div>
          </div>
        </div>
      </aside>

      <div className={`wms-shell-main ${collapsed ? 'is-collapsed' : ''}`}>
        <header className="wms-shell-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 220px' }}>
            <button type="button" className="wms-btn" style={{ minHeight: 34, padding: '6px 10px', flexShrink: 0 }} onClick={() => { if (window.innerWidth <= 900) setMobileOpen((v) => !v); else setCollapsed((v) => !v); }} aria-label="Toggle sidebar">
              ☰
            </button>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{pageTitle}</div>
              {pageSubtitle && <div className="wms-hide-mobile" style={{ fontSize: 11, color: 'var(--text-subtle)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{pageSubtitle}</div>}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'flex-end', marginLeft: 'auto', minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', minWidth: 0 }}>
              {topbarRight}
            </div>

            <div ref={menuRef} style={{ position: 'relative', flexShrink: 0 }}>
              {isLoggedIn ? (
                <button
                  type="button"
                  onClick={() => setMenuOpen((v) => !v)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label="Menu akun"
                  title={user?.namaLengkap || user?.username}
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 999,
                    border: 'none',
                    background: 'var(--brand-primary)',
                    color: '#fff',
                    fontSize: 12,
                    fontWeight: 800,
                    letterSpacing: '0.02em',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  {userInitials(user?.namaLengkap || user?.username || '')}
                </button>
              ) : (
                <a
                  href="/login"
                  aria-label="Login"
                  title="Login"
                  style={{
                    width: 34,
                    height: 34,
                    borderRadius: 999,
                    border: 'none',
                    background: 'var(--brand-primary)',
                    color: '#fff',
                    fontSize: 15,
                    fontWeight: 800,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    textDecoration: 'none',
                    flexShrink: 0,
                  }}
                >
                  →
                </a>
              )}

              {menuOpen && isLoggedIn && (
                <div
                  role="menu"
                  style={{
                    position: 'absolute',
                    right: 0,
                    top: 'calc(100% + 8px)',
                    minWidth: 230,
                    zIndex: 50,
                    background: 'var(--surface-elevated)',
                    border: '1px solid var(--border-subtle)',
                    borderRadius: 12,
                    boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
                    padding: 8,
                  }}
                >
                  <div style={{ padding: '6px 8px 10px', borderBottom: '1px solid var(--border-subtle)' }}>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {user?.namaLengkap || user?.username}
                    </div>
                    <div style={{ marginTop: 2, fontSize: 11, color: 'var(--text-subtle)' }}>{role} · Scope {scopeLabel(scope)}</div>
                  </div>

                  {(canEpic || canGea) && (
                    <div style={{ paddingTop: 8 }}>
                      <div style={{ padding: '0 8px 6px', fontSize: 9.5, fontWeight: 800, letterSpacing: '0.08em', color: 'var(--text-subtle)' }}>SWITCH GUDANG</div>
                      <div style={{ display: 'grid', gap: 2 }}>
                        {canEpic && (
                          <a
                            href="/epic"
                            onClick={() => { setMenuOpen(false); setMobileOpen(false); }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: '7px 8px',
                              borderRadius: 8,
                              textDecoration: 'none',
                              fontSize: 12,
                              fontWeight: 700,
                              color: activeModule === 'epic' ? 'var(--epic-primary)' : 'var(--text-muted)',
                              background: activeModule === 'epic' ? 'var(--brand-soft)' : 'transparent',
                              border: `1px solid ${activeModule === 'epic' ? 'var(--border-subtle)' : 'transparent'}`,
                            }}
                          >
                            <img src="/images/logo-epic.png" alt="" style={{ width: 18, height: 18, objectFit: 'contain', flexShrink: 0 }} />
                            <span style={{ flex: 1 }}>CV. EPIC</span>
                            {activeModule === 'epic' && <span style={{ fontSize: 9.5, fontWeight: 800, color: 'var(--epic-primary)' }}>AKTIF</span>}
                          </a>
                        )}
                        {canGea && (
                          <a
                            href="/gea"
                            onClick={() => { setMenuOpen(false); setMobileOpen(false); }}
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                              padding: '7px 8px',
                              borderRadius: 8,
                              textDecoration: 'none',
                              fontSize: 12,
                              fontWeight: 700,
                              color: activeModule === 'gea' ? 'var(--gea-primary)' : 'var(--text-muted)',
                              background: activeModule === 'gea' ? 'var(--brand-soft)' : 'transparent',
                              border: `1px solid ${activeModule === 'gea' ? 'var(--border-subtle)' : 'transparent'}`,
                            }}
                          >
                            <img src="/images/logo-gea.png" alt="" style={{ width: 18, height: 18, objectFit: 'contain', flexShrink: 0 }} />
                            <span style={{ flex: 1 }}>PT. GEA</span>
                            {activeModule === 'gea' && <span style={{ fontSize: 9.5, fontWeight: 800, color: 'var(--gea-primary)' }}>AKTIF</span>}
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  <div style={{ marginTop: 6, paddingTop: 6, borderTop: '1px solid var(--border-subtle)', display: 'grid', gap: 4 }}>
                    <button
                      type="button"
                      className="wms-btn"
                      onClick={() => setDarkMode((v) => !v)}
                      aria-pressed={darkMode}
                      style={{ width: '100%', minHeight: 34, justifyContent: 'flex-start', fontSize: 12 }}
                    >
                      {darkMode ? '☀ Mode Terang' : '◐ Mode Gelap'}
                    </button>
                    <button
                      type="button"
                      className="wms-btn"
                      onClick={() => void handleLogout()}
                      disabled={loggingOut}
                      style={{ width: '100%', minHeight: 34, justifyContent: 'flex-start', fontSize: 12, color: 'var(--danger)', background: 'var(--danger-soft)', borderColor: 'rgba(220, 38, 38, 0.25)' }}
                    >
                      {loggingOut ? 'Logout...' : '↪ Logout'}
                    </button>
                  </div>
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
