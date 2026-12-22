'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, type CSSProperties } from 'react';

type PortalUser = {
  id: number;
  username: string;
  namaLengkap: string;
  role: string;
  warehouseScope: 'EPIC' | 'GEA' | 'ALL' | string;
} | null;

const EPIC_COLOR = '#EA3A15';
const GEA_COLOR = '#0B419C';

const MINI_STATS = [
  { label: 'Total Produk', value: '1.248' },
  { label: 'Outbound Hari Ini', value: '36' },
  { label: 'Outlet Aktif', value: '84' },
  { label: 'Stock Opname', value: '98,2%' },
];

const MINI_BARS = [42, 58, 48, 72, 60, 88, 76];

function scopeLabel(scope: string) {
  if (scope === 'EPIC') return 'CV. EPIC';
  if (scope === 'GEA') return 'PT. GEA';
  return 'ALL';
}

function readInitialDarkMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const mode = window.localStorage.getItem('wms.color.mode');
    if (mode === 'dark') return true;
    if (mode === 'light') return false;
    return window.localStorage.getItem('wms.sidebar.dark') === '1';
  } catch {
    return false;
  }
}

export default function LandingPortal({ user, denied }: { user: PortalUser; denied?: string | null }) {
  const router = useRouter();
  const [loggingOut, setLoggingOut] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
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

  useEffect(() => {
    setDarkMode(readInitialDarkMode());
  }, []);

  useEffect(() => {
    const mode = darkMode ? 'dark' : 'light';
    try {
      window.localStorage.setItem('wms.color.mode', mode);
      window.localStorage.setItem('wms.sidebar.dark', darkMode ? '1' : '0');
    } catch {
      /* ignore */
    }
    document.documentElement.setAttribute('data-color-mode', mode);
  }, [darkMode]);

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

  function scrollToPortal(e: React.MouseEvent<HTMLAnchorElement>) {
    e.preventDefault();
    const el = document.getElementById('pilih-gudang');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  return (
    <main
      data-entity-theme="anemone"
      data-color-mode={darkMode ? 'dark' : 'light'}
      style={{ minHeight: '100vh', background: 'var(--bg-app)', padding: '22px 20px 32px', color: 'var(--text-main)', fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif' }}
    >
      <style>{LANDING_CSS}</style>
      <div style={{ maxWidth: 1160, margin: '0 auto', minHeight: 'calc(100vh - 54px)', display: 'flex', flexDirection: 'column' }}>
        <header className="lp-topbar" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14, flexWrap: 'wrap', padding: '2px 2px 14px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 40, height: 40, borderRadius: 12, background: 'var(--surface)', border: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 7, boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)' }}>
              <img src="/images/logo-anemone.png" alt="Logo Anemone" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-main)', letterSpacing: -0.2, lineHeight: 1.15 }}>my anemone</div>
              <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 1, color: 'var(--text-subtle)', marginTop: 2 }}>WMS TERPADU</div>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="wms-btn"
              onClick={() => setDarkMode((v) => !v)}
              aria-pressed={darkMode}
              title={darkMode ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
            >
              {darkMode ? '☀ Mode Terang' : '◐ Mode Gelap'}
            </button>
            {isLoggedIn ? (
              <>
                <a href={overviewHref} className="wms-btn" style={{ textDecoration: 'none' }}>Overview</a>
                <button type="button" className="wms-btn" onClick={() => void handleLogout()} disabled={loggingOut}>
                  {loggingOut ? 'Logout...' : 'Logout'}
                </button>
              </>
            ) : (
              <a href="/login" className="wms-btn wms-btn-primary" style={{ textDecoration: 'none' }}>Masuk</a>
            )}
          </div>
        </header>

        {deniedMsg && (
          <div style={{ marginBottom: 16, padding: '11px 14px', borderRadius: 12, background: 'var(--warning-soft)', color: 'var(--warning)', fontSize: 13, fontWeight: 600, border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)' }}>
            {deniedMsg}
          </div>
        )}

        <section className="lp-hero" style={{ padding: '26px 0 34px' }}>
          <div>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '5px 11px', borderRadius: 999, background: 'var(--brand-soft)', border: '1px solid var(--brand-border)', color: 'var(--brand-primary)', fontSize: 11, fontWeight: 700, letterSpacing: 0.2 }}>
              Sistem Manajemen Inventaris Modern
            </span>
            <h1 className="lp-hero-title" style={{ margin: '16px 0 0', fontSize: 'clamp(34px, 4.6vw, 54px)', lineHeight: 1.08, fontWeight: 800, letterSpacing: -1.2, color: 'var(--text-main)' }}>
              Satu kendali untuk <span style={{ color: 'var(--brand-primary)' }}>dua gudang.</span>
            </h1>
            <p style={{ margin: '16px 0 0', fontSize: 15, lineHeight: 1.65, color: 'var(--text-muted)', maxWidth: 500 }}>
              Platform terpadu untuk kontrol stok, stock opname, inbound/outbound, dan analitik CV. EPIC &amp; PT. GEA.
            </p>
            <div style={{ marginTop: 24, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <a
                href="#pilih-gudang"
                onClick={scrollToPortal}
                className="wms-btn wms-btn-primary"
                style={{ minHeight: 42, padding: '10px 18px', borderRadius: 10, fontSize: 14, fontWeight: 700, textDecoration: 'none' }}
              >
                Mulai Sekarang →
              </a>
              <a
                href={overviewHref}
                className="wms-btn"
                style={{ minHeight: 42, padding: '10px 18px', borderRadius: 10, fontSize: 14, fontWeight: 600, textDecoration: 'none' }}
              >
                Executive Overview
              </a>
            </div>
          </div>

          <div style={{ position: 'relative', minWidth: 0 }}>
            <div aria-hidden style={{ position: 'absolute', inset: '-18px', background: 'radial-gradient(circle at 70% 40%, color-mix(in srgb, var(--brand-primary) 26%, transparent), transparent 65%)', filter: 'blur(6px)', pointerEvents: 'none' }} />
            <div style={{ position: 'relative', background: 'var(--surface)', border: '1px solid var(--border-subtle)', borderRadius: 16, boxShadow: '0 20px 50px rgba(15, 23, 42, 0.12)', padding: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingBottom: 12, borderBottom: '1px solid var(--border-subtle)' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ width: 9, height: 9, borderRadius: 999, background: '#ef4444', display: 'inline-block' }} />
                  <span style={{ width: 9, height: 9, borderRadius: 999, background: '#f59e0b', display: 'inline-block' }} />
                  <span style={{ width: 9, height: 9, borderRadius: 999, background: '#22c55e', display: 'inline-block' }} />
                </div>
                <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-subtle)', letterSpacing: 0.3 }}>Dashboard Overview</div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, marginTop: 12 }}>
                {MINI_STATS.map((s) => (
                  <div key={s.label} style={{ padding: '9px 10px', borderRadius: 10, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)' }}>
                    <div style={{ fontSize: 9.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-subtle)' }}>{s.label}</div>
                    <div style={{ marginTop: 4, fontSize: 16, fontWeight: 800, color: 'var(--text-main)', fontVariantNumeric: 'tabular-nums' }}>{s.value}</div>
                  </div>
                ))}
              </div>

              <div style={{ marginTop: 12, padding: '10px 10px 4px', borderRadius: 10, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)' }}>
                <svg viewBox="0 0 320 110" role="img" aria-label="Preview grafik aktivitas gudang" style={{ width: '100%', height: 'auto', display: 'block' }}>
                  <line x1="8" y1="100" x2="312" y2="100" stroke="var(--border-subtle)" strokeWidth="1" />
                  {MINI_BARS.map((h, i) => (
                    <rect
                      key={i}
                      x={16 + i * 42}
                      y={100 - h}
                      width={26}
                      height={h}
                      rx={5}
                      fill="var(--brand-primary)"
                      opacity={i === MINI_BARS.length - 2 ? 1 : 0.78}
                    />
                  ))}
                </svg>
              </div>
            </div>
          </div>
        </section>

        <section id="pilih-gudang" style={{ padding: '6px 0 4px' }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 800, letterSpacing: 1.1, color: 'var(--text-subtle)' }}>PILIH GUDANG</div>
              <h2 style={{ margin: '5px 0 0', fontSize: 22, fontWeight: 800, letterSpacing: -0.3, color: 'var(--text-main)' }}>Masuk ke ruang kerja gudang</h2>
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>
              {isLoggedIn ? `Masuk sebagai ${user?.namaLengkap || user?.username} (${scopeLabel(scope)})` : 'Pilih entitas untuk melanjutkan'}
            </div>
          </div>
          <div className="lp-portal-grid">
            {canEpic && <EntityCard color={EPIC_COLOR} badge="CV. EPIC" title="Gudang CV. EPIC" href={enterHref('epic')} logoSrc="/images/logo-epic.png" logoAlt="Logo CV. EPIC" />}
            {canGea && <EntityCard color={GEA_COLOR} badge="PT. GEA" title="Gudang PT. GEA" href={enterHref('gea')} logoSrc="/images/logo-gea.png" logoAlt="Logo PT. GEA" />}
          </div>
        </section>

        {(canOverview || canManageUsers) && (
          <section style={{ marginTop: 20, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
            {canOverview && <QuickCard title="Executive Overview" desc="Pantau ringkasan lintas gudang & performa pengiriman." href={overviewHref} />}
            {canManageUsers && <QuickCard title="HR Watchlist Cabang Baru" desc="Pantau outlet/cabang baru dalam masa pemantauan HR." href="/hr-watchlist" />}
            {canManageUsers && <QuickCard title="Kelola User" desc="Tambah, ubah role, dan atur akses gudang pengguna." href="/users" />}
          </section>
        )}

        <footer style={{ marginTop: 'auto', paddingTop: 32, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-subtle)' }}>
          <span>© {new Date().getFullYear()} Anemone</span>
          <span>WMS Inventory Control</span>
        </footer>
      </div>
    </main>
  );
}

function EntityCard(props: { color: string; badge: string; title: string; href: string; logoSrc: string; logoAlt: string }) {
  const { color, badge, title, href, logoSrc, logoAlt } = props;
  const accentVar = { '--accent': color } as CSSProperties;
  return (
    <a
      href={href}
      className="lp-entity-card"
      style={{
        ...accentVar,
        padding: 22,
        display: 'flex',
        flexDirection: 'column',
        gap: 14,
        minHeight: 190,
        position: 'relative',
        overflow: 'hidden',
        textDecoration: 'none',
        color: 'inherit',
        background: 'var(--surface)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 16,
        boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ width: 58, height: 58, borderRadius: 14, background: `color-mix(in srgb, ${color} 12%, var(--surface))`, border: `1px solid color-mix(in srgb, ${color} 28%, var(--border-subtle))`, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 10, flexShrink: 0 }}>
          <img src={logoSrc} alt={logoAlt} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
        </div>
        <div style={{ minWidth: 0 }}>
          <h3 style={{ margin: 0, fontSize: 20, lineHeight: 1.2, color: 'var(--text-main)', fontWeight: 800, letterSpacing: -0.3 }}>{title}</h3>
          <span style={{ display: 'inline-block', marginTop: 6, padding: '2px 8px', borderRadius: 999, fontSize: 10, fontWeight: 800, letterSpacing: 0.4, color, background: `color-mix(in srgb, ${color} 10%, var(--surface))`, border: `1px solid color-mix(in srgb, ${color} 25%, var(--border-subtle))` }}>{badge}</span>
        </div>
      </div>
      <div style={{ fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.5 }}>Operasional, Stok, Inbound/Outbound &amp; Laporan</div>
      <div style={{ marginTop: 'auto', paddingTop: 12, borderTop: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <span style={{ fontSize: 12, color: 'var(--text-subtle)', fontWeight: 600 }}>Portal Operasional</span>
        <span style={{ fontSize: 13, fontWeight: 800, color }}>Masuk →</span>
      </div>
    </a>
  );
}

function QuickCard({ title, desc, href }: { title: string; desc: string; href: string }) {
  return (
    <a
      href={href}
      className="lp-quick-card"
      style={{ padding: 18, textDecoration: 'none', display: 'block', minHeight: 92, color: 'inherit', background: 'var(--surface)', border: '1px solid var(--border-subtle)', borderRadius: 14, boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)' }}
    >
      <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>{title}</div>
      <div style={{ marginTop: 6, fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.6 }}>{desc}</div>
    </a>
  );
}

const LANDING_CSS = `
.lp-hero { display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 32px; align-items: center; }
.lp-portal-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
.lp-entity-card { transition: transform 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease; }
.lp-entity-card:hover {
  transform: translateY(-3px);
  border-color: color-mix(in srgb, var(--accent) 45%, var(--border-subtle)) !important;
  box-shadow: 0 14px 30px color-mix(in srgb, var(--accent) 16%, transparent) !important;
}
.lp-quick-card { transition: transform 0.15s ease, border-color 0.15s ease; }
.lp-quick-card:hover { transform: translateY(-2px); border-color: var(--brand-border) !important; }
@media (max-width: 900px) {
  .lp-hero { grid-template-columns: 1fr; gap: 24px; }
  .lp-portal-grid { grid-template-columns: 1fr; }
}
@media (max-width: 560px) {
  .lp-hero-title { letter-spacing: -0.7px !important; }
}
`;
