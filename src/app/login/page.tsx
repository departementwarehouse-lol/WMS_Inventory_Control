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
  const allowed = new Set(['/', '/overview', '/epic', '/gea', '/hr-watchlist']);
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

function targetEntityLabel(target: LoginTargetEntity): string {
  if (target === 'EPIC') return 'CV. EPIC';
  if (target === 'GEA') return 'PT. GEA';
  return 'Executive Overview';
}

function targetEntityBadge(target: LoginTargetEntity): string {
  if (target === 'EPIC') return 'Portal Gudang CV. EPIC';
  if (target === 'GEA') return 'Portal Gudang PT. GEA';
  return 'Portal Executive Overview';
}

function targetEntityColor(target: LoginTargetEntity | null): string {
  if (target === 'EPIC') return EPIC_COLOR;
  if (target === 'GEA') return GEA_COLOR;
  return '#111827';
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
  return pathOnly === '/' || pathOnly === '/hr-watchlist';
}

function resolvePostLoginPath(next: string | null, scopeRaw: string | undefined, target: LoginTargetEntity | null): { path: string; notice: string | null } {
  const scope = String(scopeRaw || 'ALL').toUpperCase();
  const desired = next || (target ? targetEntityToPath(target) : null);
  if (desired) {
    if (isAllowedNext(desired, scope)) return { path: desired, notice: null };
    const fallback = scopeDefaultPath(scope);
    const targetLabel = desired.startsWith('/gea') ? 'PT. GEA' : desired.startsWith('/epic') ? 'CV. EPIC' : desired.startsWith('/overview') ? 'Executive Overview' : desired;
    const scopeLabel = scope === 'EPIC' ? 'CV. EPIC' : scope === 'GEA' ? 'PT. GEA' : 'ALL';
    return {
      path: fallback,
      notice: `Akses ke ${targetLabel} tidak diizinkan untuk scope ${scopeLabel}. Anda diarahkan ke halaman yang sesuai.`,
    };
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

  // Keep selected target in sync when URL params change (e.g. back/forward).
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
    return () => {
      active = false;
    };
  }, [router, nextParam, selectedTarget]);

  const accent = targetEntityColor(selectedTarget);
  const headerBadge = selectedTarget ? targetEntityBadge(selectedTarget) : 'Pilih Portal Login';
  const headerTitle = selectedTarget
    ? `Login ${targetEntityLabel(selectedTarget)}`
    : 'Login Portal WMS';
  const headerLogoSrc =
    selectedTarget === 'EPIC'
      ? '/images/logo-epic.png'
      : selectedTarget === 'GEA'
        ? '/images/logo-gea.png'
        : '/images/logo-anemone.png';
  const headerLogoAlt =
    selectedTarget === 'EPIC'
      ? 'Logo CV. EPIC'
      : selectedTarget === 'GEA'
        ? 'Logo PT. GEA'
        : 'Logo Anemone';

  const subtitle = useMemo(() => {
    if (selectedTarget === 'EPIC') return 'Masuk ke portal operasional Gudang CV. EPIC.';
    if (selectedTarget === 'GEA') return 'Masuk ke portal operasional Gudang PT. GEA.';
    if (selectedTarget === 'OVERVIEW') return 'Masuk ke Executive Overview (lintas gudang, khusus scope ALL).';
    return 'Pilih portal tujuan terlebih dahulu, lalu login dengan akun yang berhak.';
  }, [selectedTarget]);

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

    if (!selectedTarget) {
      setError('Pilih portal tujuan login terlebih dahulu (CV. EPIC, PT. GEA, atau Executive Overview).');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, targetEntity: selectedTarget }),
      });
      const data = (await res.json()) as LoginResponse;
      if (!res.ok || !data.ok) {
        setError((!data.ok && data.error) || 'Username atau password salah.');
        return;
      }
      const resolved = resolvePostLoginPath(nextParam, data.user.warehouseScope, selectedTarget);
      if (resolved.notice) {
        setNotice(resolved.notice);
        setTimeout(() => {
          router.replace(resolved.path);
          router.refresh();
        }, 900);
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

  return (
    <main
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px',
        background: 'linear-gradient(180deg, #f8fafc 0%, #f3f4f6 100%)',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 480,
          background: '#ffffff',
          border: '1px solid #e5e7eb',
          borderTop: `5px solid ${accent}`,
          borderRadius: 14,
          padding: '28px 24px',
          boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
        }}
      >
        <div style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
            <div style={{ width: 58, height: 58, borderRadius: 12, border: '1px solid #e5e7eb', background: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, padding: 6 }}>
              <img src={headerLogoSrc} alt={headerLogoAlt} style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
            </div>
            <div style={{ minWidth: 0 }}>
              <p style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: 0.4, color: '#6b7280' }}>
                LOGIN PORTAL
              </p>
              <div style={{ marginTop: 8, marginBottom: 10, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={badge(accent)}>{headerBadge}</span>
                {selectedTarget && <span style={{ fontSize: 12, color: '#6b7280' }}>Target: {targetEntityLabel(selectedTarget)}</span>}
              </div>
              <h1 style={{ margin: '0 0 8px', fontSize: 26, lineHeight: 1.2, color: '#111827' }}>
                {headerTitle}
              </h1>
              <p style={{ margin: 0, fontSize: 13, color: '#6b7280' }}>WMS Inventory Control - Jaringan Distribusi Anemone</p>
            </div>
          </div>
        </div>

        <p style={{ marginTop: 0, marginBottom: 16, fontSize: 14, color: '#4b5563', lineHeight: 1.6 }}>
          {subtitle}
        </p>

        {!selectedTarget && (
          <div style={{ marginBottom: 16 }}>
            <p style={{ margin: '0 0 10px', fontSize: 12, fontWeight: 700, color: '#374151', textTransform: 'uppercase', letterSpacing: 0.3 }}>
              Pilih portal tujuan
            </p>
            <div style={{ display: 'grid', gap: 10 }}>
              <button type="button" onClick={() => chooseTarget('EPIC')} style={chooserBtnStyle(EPIC_COLOR)}>
                <span style={{ fontWeight: 800 }}>CV. EPIC</span>
                <span style={chooserSubStyle}>Portal Gudang CV. EPIC</span>
              </button>
              <button type="button" onClick={() => chooseTarget('GEA')} style={chooserBtnStyle(GEA_COLOR)}>
                <span style={{ fontWeight: 800 }}>PT. GEA</span>
                <span style={chooserSubStyle}>Portal Gudang PT. GEA</span>
              </button>
              <button type="button" onClick={() => chooseTarget('OVERVIEW')} style={chooserBtnStyle('#111827')}>
                <span style={{ fontWeight: 800 }}>Executive Overview</span>
                <span style={chooserSubStyle}>Lintas gudang (khusus scope ALL)</span>
              </button>
            </div>
          </div>
        )}

        {selectedTarget && (
          <div style={{ marginBottom: 14, display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: '#6b7280' }}>Portal dipilih: <strong style={{ color: '#111827' }}>{targetEntityLabel(selectedTarget)}</strong></span>
            <button type="button" onClick={() => { setSelectedTarget(null); setError(null); setNotice(null); router.replace('/login'); }} style={linkBtnStyle}>
              Ganti portal
            </button>
          </div>
        )}

        {checking ? (
          <p style={{ fontSize: 14, color: '#6b7280' }}>Memeriksa sesi...</p>
        ) : (
          <form onSubmit={onSubmit}>
            <label style={labelStyle} htmlFor="username">
              Username
            </label>
            <input
              id="username"
              name="username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              style={inputStyle}
              placeholder="Masukkan username"
              required
            />

            <label style={{ ...labelStyle, marginTop: 12 }} htmlFor="password">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              style={inputStyle}
              placeholder="Masukkan password"
              required
            />

            {notice && (
              <div
                role="status"
                style={{
                  marginTop: 12,
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: '#fffbeb',
                  color: '#92400e',
                  border: '1px solid #fde68a',
                  fontSize: 13,
                }}
              >
                {notice}
              </div>
            )}

            {error && (
              <div
                role="alert"
                style={{
                  marginTop: 12,
                  padding: '10px 12px',
                  borderRadius: 8,
                  background: '#fef2f2',
                  color: '#b91c1c',
                  border: '1px solid #fecaca',
                  fontSize: 13,
                }}
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              style={{
                marginTop: 18,
                width: '100%',
                padding: '11px 14px',
                borderRadius: 8,
                border: 'none',
                background: loading ? '#6b7280' : accent,
                color: '#ffffff',
                fontSize: 14,
                fontWeight: 700,
                cursor: loading ? 'not-allowed' : 'pointer',
              }}
            >
              {loading ? 'Memproses...' : selectedTarget ? `Login ke ${targetEntityLabel(selectedTarget)}` : 'Login'}
            </button>
          </form>
        )}

        <div style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <a href="/" style={{ fontSize: 12, color: '#374151', textDecoration: 'none', fontWeight: 600 }}>Kembali ke Landing Page</a>
          <p style={{ margin: 0, fontSize: 12, color: '#6b7280' }}>Akses dibatasi untuk akun WMS yang aktif.</p>
        </div>
      </div>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}><p style={{ color: '#6b7280' }}>Memuat...</p></main>}>
      <LoginPageInner />
    </Suspense>
  );
}

function badge(color: string): React.CSSProperties {
  return {
    display: 'inline-block',
    padding: '5px 12px',
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 800,
    color,
    background: '#ffffff',
    border: `1px solid ${color}`,
  };
}

function chooserBtnStyle(color: string): React.CSSProperties {
  return {
    width: '100%',
    textAlign: 'left',
    padding: '12px 14px',
    borderRadius: 10,
    border: `1px solid ${color}`,
    background: '#fff',
    color: '#111827',
    cursor: 'pointer',
    display: 'flex',
    flexDirection: 'column',
    gap: 3,
  };
}

const chooserSubStyle: React.CSSProperties = {
  fontSize: 12,
  color: '#6b7280',
};

const linkBtnStyle: React.CSSProperties = {
  padding: 0,
  border: 'none',
  background: 'transparent',
  color: '#2563eb',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  textDecoration: 'underline',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  marginBottom: 6,
  fontSize: 13,
  fontWeight: 600,
  color: '#374151',
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 12px',
  borderRadius: 8,
  border: '1px solid #d1d5db',
  fontSize: 14,
  outline: 'none',
  boxSizing: 'border-box',
  background: '#ffffff',
  color: '#111827',
};
