'use client';

import { FormEvent, Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

type LoginTargetEntity = 'EPIC' | 'GEA' | 'OVERVIEW';
type SessionUser = { id: number; username: string; namaLengkap: string; role: string; warehouseScope?: string };
type LoginResponse =
  | { ok: true; user: SessionUser; targetEntity?: LoginTargetEntity | null }
  | { ok: false; error?: string; code?: string };

const EPIC_COLOR = '#EA3A15';
const GEA_COLOR = '#0B419C';

function sanitizeNext(value: string | null): string | null {
  if (!value) return null;
  const v = value.trim();
  if (!v.startsWith('/')) return null;
  if (v.startsWith('//')) return null;
  if (v.includes('\\')) return null;
  const qIndex = v.indexOf('?');
  const pathOnly = qIndex >= 0 ? v.slice(0, qIndex) : v;
  if (pathOnly === '/m') {
    const query = qIndex >= 0 ? v.slice(qIndex + 1) : '';
    const entity = String(new URLSearchParams(query).get('entity') ?? '').trim().toUpperCase();
    if (entity === 'EPIC' || entity === 'GEA') return `/m?entity=${entity}`;
    return '/m';
  }
  const allowed = new Set(['/', '/overview', '/epic', '/gea', '/hr-watchlist', '/users']);
  return allowed.has(pathOnly) ? v : null;
}

function normalizeTargetEntity(value: string | null): LoginTargetEntity | null {
  const raw = String(value ?? '').trim().toUpperCase();
  if (raw === 'EPIC' || raw === 'GEA' || raw === 'OVERVIEW') return raw;
  return null;
}

function targetEntityFromNext(next: string | null): LoginTargetEntity | null {
  if (!next) return null;
  const [pathOnly, query = ''] = next.split('?');
  if (pathOnly === '/epic') return 'EPIC';
  if (pathOnly === '/gea') return 'GEA';
  if (pathOnly === '/overview') return 'OVERVIEW';
  if (pathOnly === '/m') {
    const entity = String(new URLSearchParams(query).get('entity') ?? '').trim().toUpperCase();
    if (entity === 'EPIC') return 'EPIC';
    if (entity === 'GEA') return 'GEA';
  }
  return null;
}

function targetEntityToPath(target: LoginTargetEntity): string {
  if (target === 'EPIC') return '/epic';
  if (target === 'GEA') return '/gea';
  return '/overview';
}

function targetEntityColor(target: LoginTargetEntity | null): string {
  if (target === 'EPIC') return EPIC_COLOR;
  if (target === 'GEA') return GEA_COLOR;
  return 'var(--brand-primary)';
}

function scopeDefaultPath(scopeRaw: string | undefined): string {
  const scope = String(scopeRaw || 'ALL').toUpperCase();
  if (scope === 'EPIC') return '/epic';
  if (scope === 'GEA') return '/gea';
  return '/overview';
}

function isAllowedNext(next: string, scopeRaw: string | undefined): boolean {
  const scope = String(scopeRaw || 'ALL').toUpperCase();
  const pathOnly = next.split('?')[0];
  if (pathOnly === '/m') return scope === 'ALL' || scope === 'EPIC' || scope === 'GEA';
  if (pathOnly === '/epic') return scope === 'ALL' || scope === 'EPIC';
  if (pathOnly === '/gea') return scope === 'ALL' || scope === 'GEA';
  if (pathOnly === '/overview') return scope === 'ALL';
  return pathOnly === '/' || pathOnly === '/hr-watchlist' || pathOnly === '/users';
}

function isMobileNextPath(next: string | null): boolean {
  return !!next && next.split('?')[0] === '/m';
}

function resolvePostLoginPath(next: string | null, scopeRaw: string | undefined, target: LoginTargetEntity | null): { path: string; notice: string | null } {
  const scope = String(scopeRaw || 'ALL').toUpperCase();
  const desired = next || (target ? targetEntityToPath(target) : null);
  if (desired) {
    if (isAllowedNext(desired, scope)) return { path: desired, notice: null };
    const fallback = scopeDefaultPath(scope);
    const targetLabel = desired.startsWith('/gea') ? 'PT. GEA' : desired.startsWith('/epic') ? 'CV. EPIC' : desired.startsWith('/overview') ? 'Executive Overview' : desired;
    const scopeLabel = scope === 'EPIC' ? 'CV. EPIC' : scope === 'GEA' ? 'PT. GEA' : 'ALL';
    return { path: fallback, notice: `Akses ke ${targetLabel} tidak diizinkan untuk scope ${scopeLabel}. Anda diarahkan ke halaman yang sesuai.` };
  }
  return { path: scopeDefaultPath(scope), notice: null };
}

const FEATURES: { title: string; desc: string; icon: string }[] = [
  { title: 'Real-time Stok', desc: 'Pantau pergerakan stok setiap saat', icon: 'M4 7h16M4 12h16M4 17h10' },
  { title: 'Multi-Gudang', desc: 'Satu akun untuk CV. EPIC & PT. GEA', icon: 'M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6' },
  { title: 'Audit Siap Cetak', desc: 'Laporan opname & pengiriman rapi', icon: 'M8 3h8l4 4v14H4V3h4zm0 8h8M8 15h6' },
];

function LoginPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = sanitizeNext(searchParams.get('next'));
  const isMobileNext = isMobileNextPath(nextParam);
  const denied = searchParams.get('denied');

  const initialTarget = normalizeTargetEntity(searchParams.get('entity')) || targetEntityFromNext(nextParam);
  const [selectedTarget, setSelectedTarget] = useState<LoginTargetEntity | null>(initialTarget);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    setSelectedTarget(normalizeTargetEntity(searchParams.get('entity')) || targetEntityFromNext(sanitizeNext(searchParams.get('next'))));
  }, [searchParams]);

  useEffect(() => {
    if (denied === 'epic') setNotice('Akses ke CV. EPIC ditolak untuk akun ini. Silakan login dengan akun yang sesuai.');
    if (denied === 'gea') setNotice('Akses ke PT. GEA ditolak untuk akun ini. Silakan login dengan akun yang sesuai.');
  }, [denied]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        if (!active) return;
        if (res.ok) {
          const data = (await res.json()) as { ok: boolean; user?: SessionUser };
          const scope = data.user?.warehouseScope;
          const resolved = resolvePostLoginPath(nextParam, scope, selectedTarget);
          router.replace(resolved.path);
          return;
        }
      } catch {
        // ignore and show login form
      } finally {
        if (active) setChecking(false);
      }
    })();
    return () => { active = false; };
  }, [router, nextParam, selectedTarget]);

  const accent = targetEntityColor(selectedTarget);
  const headerTitle = useMemo(() => {
    if (selectedTarget === 'EPIC') return 'Login Gudang CV. EPIC';
    if (selectedTarget === 'GEA') return 'Login Gudang PT. GEA';
    if (selectedTarget === 'OVERVIEW') return 'Login Executive Overview';
    return 'Login WMS';
  }, [selectedTarget]);

  const companyName = useMemo(() => {
    if (selectedTarget === 'EPIC') return 'CV. EDUKASI PRATAMA INSAN CEMERLANG';
    if (selectedTarget === 'GEA') return 'PT. GUDANG EDUKASI ANAK';
    return 'Jaringan Distribusi Anemone';
  }, [selectedTarget]);

  const headerLogoSrc = selectedTarget === 'EPIC' ? '/images/logo-epic.png' : selectedTarget === 'GEA' ? '/images/logo-gea.png' : '/images/logo-anemone.png';
  const headerLogoAlt = selectedTarget === 'EPIC' ? 'Logo CV. EPIC' : selectedTarget === 'GEA' ? 'Logo PT. GEA' : 'Logo Anemone';

  function chooseTarget(target: LoginTargetEntity) {
    setError(null);
    setNotice(null);
    setSelectedTarget(target);
    if (isMobileNext) {
      const params = new URLSearchParams();
      params.set('entity', target);
      params.set('next', nextParam || '/m');
      router.replace(`/login?${params.toString()}`);
      return;
    }
    const next = targetEntityToPath(target);
    router.replace(`/login?entity=${target}&next=${encodeURIComponent(next)}`);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!selectedTarget && !isMobileNext) { setError('Pilih portal tujuan terlebih dahulu.'); return; }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(isMobileNext ? { username, password } : { username, password, targetEntity: selectedTarget }),
      });
      const data = (await res.json()) as LoginResponse;
      if (!res.ok || !data.ok) { setError((!data.ok && data.error) || 'Username atau password salah.'); return; }
      const resolved = resolvePostLoginPath(nextParam, data.user.warehouseScope, selectedTarget);
      if (resolved.notice) {
        setNotice(resolved.notice);
        setTimeout(() => { router.replace(resolved.path); router.refresh(); }, 900);
        return;
      }
      router.replace(resolved.path);
      router.refresh();
    } catch {
      setError('Tidak dapat terhubung ke server. Coba lagi.');
    } finally {
      setLoading(false);
    }
  }

  const themeClass = selectedTarget === 'EPIC' ? 'wms-theme-epic' : selectedTarget === 'GEA' ? 'wms-theme-gea' : '';
  return (
    <main data-entity-theme="anemone" style={pageStyle} className={themeClass}>
      <style>{LOGIN_CSS}</style>
      <div className="login-shell">
        {/* Left: Brand Showcase */}
        <aside className="login-brand">
          <div aria-hidden className="login-brand-glow" />
          <div className="login-brand-inner">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={{ width: 42, height: 42, borderRadius: 12, background: '#FFFFFF', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 7, flexShrink: 0, boxShadow: '0 6px 18px rgba(0,0,0,0.25)' }}>
                <img src="/images/logo-anemone.png" alt="Logo Anemone" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
              </div>
              <div>
                <div style={{ fontSize: 15, fontWeight: 800, color: '#FFFFFF', letterSpacing: -0.2, lineHeight: 1.15 }}>my anemone</div>
                <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: 1, color: '#94A3B8', marginTop: 2 }}>WMS TERPADU</div>
              </div>
            </div>

            <div style={{ marginTop: 44 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', padding: '5px 11px', borderRadius: 999, background: 'color-mix(in srgb, var(--brand-primary) 20%, transparent)', border: '1px solid color-mix(in srgb, var(--brand-primary) 45%, transparent)', color: '#E0F7FB', fontSize: 10.5, fontWeight: 800, letterSpacing: 0.7 }}>
                WMS INVENTORY CONTROL
              </span>
              <h1 style={{ margin: '16px 0 0', fontSize: 'clamp(34px, 4vw, 48px)', lineHeight: 1.08, fontWeight: 800, letterSpacing: -1.1, color: '#FFFFFF' }}>
                WMS Terpadu
              </h1>
              <p style={{ margin: '16px 0 0', fontSize: 14.5, lineHeight: 1.65, color: '#CBD5E1', maxWidth: 400 }}>
                Platform terpadu untuk kontrol stok, stock opname, inbound/outbound, dan analitik CV. EPIC &amp; PT. GEA.
              </p>
            </div>

            <ul style={{ listStyle: 'none', margin: '36px 0 0', padding: 0, display: 'grid', gap: 14 }}>
              {FEATURES.map((f) => (
                <li key={f.title} style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <span style={{ width: 36, height: 36, borderRadius: 10, background: 'rgba(255,255,255,0.08)', border: '1px solid rgba(255,255,255,0.12)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--brand-primary)" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d={f.icon} />
                    </svg>
                  </span>
                  <span style={{ minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 13.5, fontWeight: 700, color: '#F1F5F9' }}>{f.title}</span>
                    <span style={{ display: 'block', marginTop: 1, fontSize: 12, color: '#94A3B8' }}>{f.desc}</span>
                  </span>
                </li>
              ))}
            </ul>

            <div style={{ marginTop: 'auto', paddingTop: 32, fontSize: 11.5, color: '#64748B' }}>
              © {new Date().getFullYear()} Anemone · WMS Inventory Control
            </div>
          </div>
        </aside>

        {/* Right: Login Form */}
        <section className="login-form-panel">
          <div style={cardStyle}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div style={logoWrapStyle}>
                <img src={headerLogoSrc} alt={headerLogoAlt} style={logoStyle} />
              </div>
              <div style={{ minWidth: 0 }}>
                <p style={eyebrowStyle}>{headerTitle}</p>
                <h2 style={titleStyle}>Masuk ke Akun</h2>
              </div>
            </div>
            <p style={companyStyle}>{companyName}</p>

            <div style={pillRowStyle}>
              <Pill active={selectedTarget === 'EPIC'} color={EPIC_COLOR} label="CV. EPIC" onClick={() => chooseTarget('EPIC')} />
              <Pill active={selectedTarget === 'GEA'} color={GEA_COLOR} label="PT. GEA" onClick={() => chooseTarget('GEA')} />
              <Pill active={selectedTarget === 'OVERVIEW'} color="var(--text-muted)" label="Overview" onClick={() => chooseTarget('OVERVIEW')} />
            </div>

            {checking ? (
              <p style={{ fontSize: 14, color: 'var(--text-muted)', textAlign: 'center', margin: '24px 0 0' }}>Memeriksa sesi...</p>
            ) : (
              <form onSubmit={onSubmit} style={{ marginTop: 18 }}>
                <label style={labelStyle} htmlFor="username">Username</label>
                <input id="username" name="username" type="text" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} style={inputStyle} className="login-input" placeholder="Masukkan username" required />

                <label style={{ ...labelStyle, marginTop: 14 }} htmlFor="password">Password</label>
                <input id="password" name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={inputStyle} className="login-input" placeholder="Masukkan password" required />

                {notice && <div role="status" style={noticeBoxStyle}>{notice}</div>}
                {error && <div role="alert" style={errorBoxStyle}>{error}</div>}

                <button type="submit" disabled={loading} style={submitStyle(accent, loading)}>
                  {loading ? 'Memproses...' : 'Masuk'}
                </button>
              </form>
            )}

            <a href="/" style={backLinkStyle}>← Kembali ke Portal</a>
          </div>
        </section>
      </div>
    </main>
  );
}

function Pill({ active, color, label, onClick }: { active: boolean; color: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: '7px 14px',
        borderRadius: 999,
        border: 'none',
        background: active ? 'var(--surface)' : 'transparent',
        color: active ? color : 'var(--text-muted)',
        fontSize: 12,
        fontWeight: 700,
        cursor: 'pointer',
        boxShadow: active ? `0 1px 4px rgba(15,23,42,0.08), inset 0 0 0 1px color-mix(in srgb, ${color} 25%, transparent)` : 'none',
        transition: 'all .15s ease',
      }}
    >
      {label}
    </button>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main data-entity-theme="anemone" style={pageStyle}><p style={{ color: 'var(--text-muted)' }}>Memuat...</p></main>}>
      <LoginPageInner />
    </Suspense>
  );
}

const pageStyle: React.CSSProperties = { minHeight: '100vh', background: 'var(--bg-app)', color: 'var(--text-main)', fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif' };
const cardStyle: React.CSSProperties = { width: '100%', maxWidth: 440, background: 'var(--surface)', border: '1px solid var(--border-subtle)', borderRadius: 20, padding: '28px 28px 24px', boxShadow: 'var(--shadow-md)' };
const logoWrapStyle: React.CSSProperties = { width: 52, height: 52, borderRadius: 14, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 9, flexShrink: 0 };
const logoStyle: React.CSSProperties = { width: '100%', height: '100%', objectFit: 'contain', display: 'block' };
const eyebrowStyle: React.CSSProperties = { margin: 0, fontSize: 10.5, fontWeight: 800, letterSpacing: 0.9, color: 'var(--text-subtle)', textTransform: 'uppercase' };
const titleStyle: React.CSSProperties = { margin: '4px 0 0', fontSize: 24, lineHeight: 1.2, color: 'var(--text-main)', fontWeight: 800, letterSpacing: -0.4 };
const companyStyle: React.CSSProperties = { margin: '10px 0 0', fontSize: 10.5, lineHeight: 1.6, color: 'var(--text-subtle)', letterSpacing: 0.6, fontWeight: 700, textTransform: 'uppercase', minHeight: 16 };
const pillRowStyle: React.CSSProperties = { marginTop: 18, display: 'flex', gap: 4, justifyContent: 'center', flexWrap: 'wrap', padding: 4, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', borderRadius: 999, width: 'fit-content' };
const labelStyle: React.CSSProperties = { display: 'block', marginBottom: 6, fontSize: 12.5, fontWeight: 700, color: 'var(--text-muted)' };
const inputStyle: React.CSSProperties = { width: '100%', height: 38, minHeight: 38, padding: '8px 12px', borderRadius: 10, border: '1px solid var(--border-strong)', fontSize: 13.5, boxSizing: 'border-box', background: 'var(--surface)', color: 'var(--text-main)', outline: 'none' };
const noticeBoxStyle: React.CSSProperties = { marginTop: 14, padding: '10px 12px', borderRadius: 10, background: 'var(--warning-soft)', color: 'var(--warning)', fontSize: 12.5, lineHeight: 1.55, border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)', fontWeight: 600 };
const errorBoxStyle: React.CSSProperties = { marginTop: 14, padding: '10px 12px', borderRadius: 10, background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 12.5, lineHeight: 1.55, border: '1px solid color-mix(in srgb, var(--danger) 35%, transparent)', fontWeight: 600 };
function submitStyle(_color: string, loading: boolean): React.CSSProperties { return { marginTop: 18, width: '100%', height: 40, minHeight: 40, padding: '9px 16px', borderRadius: 10, border: 'none', background: loading ? 'var(--text-subtle)' : 'var(--brand-primary)', color: '#FFFFFF', fontSize: 14, fontWeight: 700, cursor: loading ? 'not-allowed' : 'pointer', boxShadow: loading ? 'none' : '0 6px 16px color-mix(in srgb, var(--brand-primary) 30%, transparent)', transition: 'filter .15s ease' }; }
const backLinkStyle: React.CSSProperties = { display: 'block', marginTop: 18, textAlign: 'center', fontSize: 12, color: 'var(--text-muted)', textDecoration: 'none', fontWeight: 600 };

const LOGIN_CSS = `
.login-shell {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 1fr 1fr;
}
.login-brand {
  position: relative;
  overflow: hidden;
  padding: 40px clamp(28px, 4.5vw, 64px);
  background: linear-gradient(160deg, #0B1220 0%, #111C2E 55%, #0B1220 100%);
  color: #FFFFFF;
  display: flex;
}
.login-brand-glow {
  position: absolute;
  inset: -20%;
  background:
    radial-gradient(circle at 20% 20%, color-mix(in srgb, var(--brand-primary) 38%, transparent), transparent 55%),
    radial-gradient(circle at 85% 80%, color-mix(in srgb, var(--brand-primary) 22%, transparent), transparent 50%);
  pointer-events: none;
}
.login-brand-inner {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  max-width: 480px;
  margin: 0 auto;
  min-height: 100%;
}
.login-form-panel {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 32px 22px;
  background: var(--bg-app);
}
.login-input {
  transition: border-color .15s ease, box-shadow .15s ease;
}
.login-input:focus {
  border-color: var(--brand-primary);
  box-shadow: 0 0 0 3px var(--brand-ring);
}
.login-input::placeholder { color: var(--text-subtle); }
[data-color-mode="dark"] .login-brand {
  background: linear-gradient(160deg, #060B14 0%, #0D1626 55%, #060B14 100%);
}
@media (max-width: 900px) {
  .login-shell { grid-template-columns: 1fr; }
  .login-brand { padding: 26px 22px 30px; }
  .login-brand-inner { max-width: 560px; }
  .login-form-panel { padding: 22px 16px 36px; align-items: flex-start; }
}
`;
