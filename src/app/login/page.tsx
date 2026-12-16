'use client';

import { FormEvent, Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

type LoginTargetEntity = 'EPIC' | 'GEA' | 'OVERVIEW';
type SessionUser = { id: number; username: string; namaLengkap: string; role: string; warehouseScope?: string };
type LoginResponse =
  | { ok: true; user: SessionUser; targetEntity?: LoginTargetEntity | null }
  | { ok: false; error?: string; code?: string };

const EPIC_COLOR = '#EA580C';
const GEA_COLOR = '#1D4ED8';

function sanitizeNext(value: string | null): string | null {
  if (!value) return null;
  const v = value.trim();
  if (!v.startsWith('/')) return null;
  if (v.startsWith('//')) return null;
  const allowed = new Set(['/', '/overview', '/epic', '/gea', '/hr-watchlist', '/users']);
  const pathOnly = v.split('?')[0];
  return allowed.has(pathOnly) ? v : null;
}

function normalizeTargetEntity(value: string | null): LoginTargetEntity | null {
  const raw = String(value ?? '').trim().toUpperCase();
  if (raw === 'EPIC' || raw === 'GEA' || raw === 'OVERVIEW') return raw;
  return null;
}

function targetEntityFromNext(next: string | null): LoginTargetEntity | null {
  if (!next) return null;
  const pathOnly = next.split('?')[0];
  if (pathOnly === '/epic') return 'EPIC';
  if (pathOnly === '/gea') return 'GEA';
  if (pathOnly === '/overview') return 'OVERVIEW';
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
  return '#475569';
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
  if (pathOnly === '/epic') return scope === 'ALL' || scope === 'EPIC';
  if (pathOnly === '/gea') return scope === 'ALL' || scope === 'GEA';
  if (pathOnly === '/overview') return scope === 'ALL';
  return pathOnly === '/' || pathOnly === '/hr-watchlist' || pathOnly === '/users';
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

function LoginPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextParam = sanitizeNext(searchParams.get('next'));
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
    const next = targetEntityToPath(target);
    router.replace(`/login?entity=${target}&next=${encodeURIComponent(next)}`);
  }

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (!selectedTarget) { setError('Pilih portal tujuan terlebih dahulu.'); return; }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, targetEntity: selectedTarget }),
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
    <main style={pageStyle} className={themeClass}>
      <div style={cardStyle}>
        <div style={{ height: 4, background: `linear-gradient(90deg, ${accent}, ${accent}99)`, margin: '-30px -30px 24px' }} />

        <div style={pillRowStyle}>
          <Pill active={selectedTarget === 'EPIC'} color={EPIC_COLOR} label="CV. EPIC" onClick={() => chooseTarget('EPIC')} />
          <Pill active={selectedTarget === 'GEA'} color={GEA_COLOR} label="PT. GEA" onClick={() => chooseTarget('GEA')} />
          <Pill active={selectedTarget === 'OVERVIEW'} color="#475569" label="Overview" onClick={() => chooseTarget('OVERVIEW')} />
        </div>

        <div style={logoWrapStyle}>
          <img src={headerLogoSrc} alt={headerLogoAlt} style={logoStyle} />
        </div>

        <p style={eyebrowStyle}>WMS INVENTORY CONTROL</p>
        <h1 style={titleStyle}>{headerTitle}</h1>
        <p style={companyStyle}>{companyName}</p>

        {checking ? (
          <p style={{ fontSize: 14, color: '#64748B', textAlign: 'center', margin: '24px 0 0' }}>Memeriksa sesi...</p>
        ) : (
          <form onSubmit={onSubmit} style={{ marginTop: 24 }}>
            <label style={labelStyle} htmlFor="username">Username</label>
            <input id="username" name="username" type="text" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} style={inputStyle} className="wms-soft-input" placeholder="Masukkan username" required />

            <label style={{ ...labelStyle, marginTop: 14 }} htmlFor="password">Password</label>
            <input id="password" name="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={inputStyle} className="wms-soft-input" placeholder="Masukkan password" required />

            {notice && <div role="status" style={noticeBoxStyle}>{notice}</div>}
            {error && <div role="alert" style={errorBoxStyle}>{error}</div>}

            <button type="submit" disabled={loading} style={submitStyle(accent, loading)}>
              {loading ? 'Memproses...' : 'Masuk →'}
            </button>
          </form>
        )}

        <a href="/" style={backLinkStyle}>← Kembali ke Portal Utama</a>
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
        padding: '9px 16px',
        borderRadius: 999,
        border: 'none',
        background: active ? '#FFFFFF' : 'transparent',
        color: active ? color : '#6B7280',
        fontSize: 12,
        fontWeight: 700,
        cursor: 'pointer',
        boxShadow: active ? `0 1px 4px rgba(15,23,42,0.08), inset 0 0 0 1px ${color}33` : 'none',
        transition: 'all .15s ease',
      }}
    >
      {label}
    </button>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main style={pageStyle}><p style={{ color: '#64748B' }}>Memuat...</p></main>}>
      <LoginPageInner />
    </Suspense>
  );
}

const pageStyle: React.CSSProperties = { minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '28px 20px', background: '#F4F6F9', fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial, sans-serif' };
const cardStyle: React.CSSProperties = { width: '100%', maxWidth: 460, background: '#FFFFFF', border: '1px solid rgba(226,232,240,0.75)', borderRadius: 20, padding: '30px 30px 26px', boxShadow: '0 8px 28px rgba(15, 23, 42, 0.06)', overflow: 'hidden' };
const logoWrapStyle: React.CSSProperties = { width: 72, height: 72, margin: '0 auto 18px', borderRadius: 18, background: '#F8FAFC', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12, boxShadow: '0 1px 2px rgba(15,23,42,0.03)' };
const logoStyle: React.CSSProperties = { width: '100%', height: '100%', objectFit: 'contain', display: 'block' };
const eyebrowStyle: React.CSSProperties = { margin: 0, fontSize: 11, fontWeight: 800, letterSpacing: 1.1, color: '#94A3B8', textAlign: 'center' };
const titleStyle: React.CSSProperties = { margin: '8px 0 0', fontSize: 30, lineHeight: 1.2, color: '#2F343A', fontWeight: 800, textAlign: 'center', letterSpacing: -0.4 };
const companyStyle: React.CSSProperties = { margin: '10px 0 0', fontSize: 11, lineHeight: 1.75, color: '#7B8794', textAlign: 'center', letterSpacing: 0.8, fontWeight: 700, textTransform: 'uppercase', minHeight: 18 };
const pillRowStyle: React.CSSProperties = { marginBottom: 24, display: 'inline-flex', gap: 4, justifyContent: 'center', flexWrap: 'wrap', padding: 4, background: '#F4F6F9', borderRadius: 999, marginLeft: 'auto', marginRight: 'auto', width: 'fit-content' };
const labelStyle: React.CSSProperties = { display: 'block', marginBottom: 6, fontSize: 13, fontWeight: 600, color: '#475569' };
const inputStyle: React.CSSProperties = { width: '100%', minHeight: 42, padding: '10px 14px', borderRadius: 12, border: '1px solid #D7DFE8', fontSize: 14, outline: 'none', boxSizing: 'border-box', background: '#FFFFFF', color: '#1F2937' };
const noticeBoxStyle: React.CSSProperties = { marginTop: 14, padding: '11px 13px', borderRadius: 12, background: '#FFF9EE', color: '#92400E', fontSize: 13, lineHeight: 1.6 };
const errorBoxStyle: React.CSSProperties = { marginTop: 14, padding: '11px 13px', borderRadius: 12, background: '#FEF5F5', color: '#B91C1C', fontSize: 13, lineHeight: 1.6 };
function submitStyle(color: string, loading: boolean): React.CSSProperties { return { marginTop: 20, width: '100%', minHeight: 44, padding: '12px 16px', borderRadius: 12, border: 'none', background: loading ? '#94A3B8' : color, color: '#FFFFFF', fontSize: 14, fontWeight: 700, cursor: loading ? 'not-allowed' : 'pointer', boxShadow: loading ? 'none' : '0 6px 16px rgba(15,23,42,0.08)' }; }
const backLinkStyle: React.CSSProperties = { display: 'block', marginTop: 20, textAlign: 'center', fontSize: 12, color: '#64748B', textDecoration: 'none', fontWeight: 600 };
