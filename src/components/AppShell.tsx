'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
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

  const workspaceTabs: { key: WorkspaceTabKey; label: string; icon: IconName; badge?: number; badgeTone?: 'warn' | 'danger' }[] = [
    { key: 'stok', label: 'Kontrol Stok', icon: 'layers' },
    { key: 'inbound', label: 'Inbound & QC', icon: 'inbox' },
    { key: 'outbound', label: 'Outbound DO', icon: 'truck', badge: workspaceNav?.counts?.activeDo || undefined, badgeTone: 'warn' },
    { key: 'opname', label: 'Stock Opname', icon: 'clipboard-check', badge: workspaceNav?.counts?.openOpname || undefined, badgeTone: 'danger' },
    { key: 'procurement', label: 'Pengajuan Order', icon: 'file-text' },
  ];

  const adminItems: { label: string; icon: IconName }[] = [
    { label: 'Master Data & Cut-Over', icon: 'database' },
    { label: 'Transfer Antar Gudang', icon: 'arrows-lr' },
    { label: 'Pusat Laporan', icon: 'report' },
  ];
  const moreItems = ['Import Data (CSV)', 'Export Excel/PDF', 'Template Master Data'];

  const brandName = activeModule === 'epic' ? 'CV. EPIC' : activeModule === 'gea' ? 'PT. GEA' : 'WMS Anemone';
  const brandColor = activeModule === 'epic' ? '#EA580C' : activeModule === 'gea' ? '#1D4ED8' : '#0f172a';
  const brandSoft = activeModule === 'epic' ? '#FFF7ED' : activeModule === 'gea' ? '#EFF6FF' : '#F8FAFC';
  const brandLogo = activeModule === 'epic' ? '/images/logo-epic.png' : activeModule === 'gea' ? '/images/logo-gea.png' : '/images/logo-anemone.png';

  const SideLink = ({ href, label, active, disabled, icon }: { href?: string; label: string; active?: boolean; disabled?: boolean; icon: IconName }) => {
    const className = `wms-side-link ${active ? 'is-active' : ''} ${disabled ? 'is-disabled' : ''}`;
    const style = active ? { color: brandColor, background: brandSoft, borderColor: `${brandColor}22` } : undefined;
    const content = (
      <>
        <span className="wms-side-link-icon" style={{ color: active ? brandColor : undefined }}><Icon name={icon} /></span>
        {!collapsed && <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>}
      </>
    );
    if (disabled) return <div className={className} style={style} title={label}>{content}</div>;
    if (href) return <a href={href} className={className} style={style} title={label} onClick={() => setMobileOpen(false)}>{content}</a>;
    return <button type="button" className={className} style={style} title={label}>{content}</button>;
  };

  const EntityLink = ({ href, label, logo, active, disabled }: { href?: string; label: string; logo: string; active?: boolean; disabled?: boolean }) => {
    const className = `wms-side-link ${active ? 'is-active' : ''} ${disabled ? 'is-disabled' : ''}`;
    const accent = label.includes('EPIC') ? '#EA580C' : '#1D4ED8';
    const soft = label.includes('EPIC') ? '#FFF7ED' : '#EFF6FF';
    const style = active ? { color: accent, background: soft, borderColor: `${accent}22` } : undefined;
    const content = (
      <>
        <img src={logo} alt={label} className="wms-entity-logo" style={{ borderColor: active ? `${accent}44` : '#E2E8F0' }} />
        {!collapsed && <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>}
      </>
    );
    if (disabled) return <div className={className} style={style} title={label}>{content}</div>;
    return <a href={href} className={className} style={style} title={label} onClick={() => setMobileOpen(false)}>{content}</a>;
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
              {canEpic ? <EntityLink href="/epic" label="CV. EPIC" logo="/images/logo-epic.png" active={activeModule === 'epic'} /> : <EntityLink label="CV. EPIC (terkunci)" logo="/images/logo-epic.png" disabled />}
              {canGea ? <EntityLink href="/gea" label="PT. GEA" logo="/images/logo-gea.png" active={activeModule === 'gea'} /> : <EntityLink label="PT. GEA (terkunci)" logo="/images/logo-gea.png" disabled />}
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
                      style={active ? { color: brandColor, background: brandSoft, borderColor: `${brandColor}22` } : undefined}
                    >
                      <span className="wms-side-link-icon" style={{ color: active ? brandColor : undefined }}><Icon name={t.icon} /></span>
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
                {adminItems.map((item) => (
                  <div key={item.label} className="wms-side-link is-disabled" title={`${item.label} (Segera Hadir)`}>
                    <span className="wms-side-link-icon"><Icon name={item.icon} /></span>
                    {!collapsed && <span style={{ flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>}
                    {!collapsed && <span style={{ fontSize: 9, color: '#94a3b8', fontWeight: 700 }}>Soon</span>}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="wms-side-group">
            {!collapsed && <div className="wms-side-group-label">Lintas Modul</div>}
            <div style={{ display: 'grid', gap: 4 }}>
              <SideLink href="/" label="Portal Utama" active={activeModule === 'portal'} icon="grid" />
              {canOverview ? <SideLink href="/overview" label="Executive Overview" active={activeModule === 'overview'} icon="bar-chart" /> : <SideLink label="Executive Overview (terkunci)" disabled icon="bar-chart" />}
              <SideLink href="/hr-watchlist" label="HR Watchlist" active={activeModule === 'hr-watchlist'} icon="user-check" />
              {canManageUsers && <SideLink href="/users" label="Kelola User" active={activeModule === 'users'} icon="users" />}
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
              {collapsed ? <span style={{ fontSize: 16, lineHeight: 1 }}>⎋</span> : (loggingOut ? 'Logout...' : 'Logout')}
            </button>
          ) : (
            <a href="/login" className="wms-btn wms-btn-primary" style={{ width: '100%', minHeight: 38 }} title="Login">{collapsed ? '→' : 'Login'}</a>
          )}
        </div>
      </aside>

      <div className={`wms-shell-main ${collapsed ? 'is-collapsed' : ''}`}>
        <header className="wms-shell-topbar">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: '1 1 220px' }}>
            <button type="button" className="wms-btn" style={{ minHeight: 34, padding: '6px 10px', flexShrink: 0 }} onClick={() => { if (window.innerWidth <= 900) setMobileOpen((v) => !v); else setCollapsed((v) => !v); }} aria-label="Toggle sidebar">
              ☰
            </button>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{pageTitle}</div>
              {pageSubtitle && <div className="wms-hide-mobile" style={{ fontSize: 11, color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{pageSubtitle}</div>}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', marginLeft: 'auto' }}>
            {topbarRight}
            <div ref={menuRef} style={{ position: 'relative', flexShrink: 0 }}>
              <button type="button" className="wms-btn" style={{ minHeight: 34, padding: '6px 10px', fontSize: 12, whiteSpace: 'nowrap' }} onClick={() => setMenuOpen((v) => !v)} aria-haspopup="menu" aria-expanded={menuOpen}>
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
