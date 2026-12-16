'use client';

import { FormEvent, Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

type SessionUser = { id: number; username: string; namaLengkap: string; role: string; warehouseScope?: string };
type LoginResponse =
  | { ok: true; user: SessionUser }
  | { ok: false; error?: string };

function sanitizeNext(value: string | null): string | null {
  if (!value) return null;
  const v = value.trim();
  if (!v.startsWith('/')) return null;
  if (v.startsWith('//')) return null;
  // allow only known internal destinations
  const allowed = new Set(['/', '/overview', '/epic', '/gea', '/hr-watchlist']);
  const pathOnly = v.split('?')[0];
  return allowed.has(pathOnly) ? v : null;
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
  // '/' and '/hr-watchlist' are safe for any logged-in user
  return pathOnly === '/' || pathOnly === '/hr-watchlist';
}

function resolvePostLoginPath(next: string | null, scopeRaw: string | undefined): { path: string; notice: string | null } {
  const scope = String(scopeRaw || 'ALL').toUpperCase();
  if (next) {
    if (isAllowedNext(next, scope)) return { path: next, notice: null };
    // requested next is outside scope
    const fallback = scopeDefaultPath(scope);
    const targetLabel = next.startsWith('/gea') ? 'PT. GEA' : next.startsWith('/epic') ? 'CV. EPIC' : next.startsWith('/overview') ? 'Executive Overview' : next;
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

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);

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
          const resolved = resolvePostLoginPath(nextParam, scope);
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
  }, [router, nextParam]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = (await res.json()) as LoginResponse;
      if (!res.ok || !data.ok) {
        setError((!data.ok && data.error) || 'Username atau password salah.');
        return;
      }
      const resolved = resolvePostLoginPath(nextParam, data.user.warehouseScope);
      if (resolved.notice) {
        // Show notice briefly then redirect to allowed page.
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
          maxWidth: 440,
          background: '#ffffff',
          border: '1px solid #e5e7eb',
          borderRadius: 14,
          padding: '28px 24px',
          boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
        }}
      >
        <div style={{ marginBottom: 20 }}>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: 0.4, color: '#6b7280' }}>
            LOGIN
          </p>
          <h1 style={{ margin: '6px 0 10px', fontSize: 24, lineHeight: 1.25, color: '#111827' }}>
            WMS Inventory Control - CV. EPIC & PT. GEA
          </h1>
          <p style={{ margin: '0 0 10px', fontSize: 13, color: '#6b7280' }}>Jaringan Distribusi Anemone</p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span style={badge('#EA580C')}>CV. EPIC</span>
            <span style={badge('#1D4ED8')}>PT. GEA</span>
          </div>
        </div>

        <p style={{ marginTop: 0, marginBottom: 18, fontSize: 14, color: '#4b5563' }}>
          {nextParam ? `Login untuk melanjutkan ke ${nextParam}.` : 'Login untuk masuk ke portal operasional gudang.'}
        </p>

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
                background: loading ? '#6b7280' : '#111827',
                color: '#ffffff',
                fontSize: 14,
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
              }}
            >
              {loading ? 'Memproses...' : 'Login'}
            </button>
          </form>
        )}

        <div style={{ marginTop: 16, display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <a href="/" style={{ fontSize: 12, color: '#374151', textDecoration: 'none' }}>Kembali ke Portal</a>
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
    padding: '4px 10px',
    borderRadius: 999,
    fontSize: 12,
    fontWeight: 700,
    color,
    background: '#ffffff',
    border: `1px solid ${color}`,
  };
}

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
