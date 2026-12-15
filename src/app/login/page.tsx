'use client';

import { FormEvent, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';

type LoginResponse =
  | { ok: true; user: { id: number; username: string; namaLengkap: string; role: string } }
  | { ok: false; error?: string };

export default function LoginPage() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/auth/me', { cache: 'no-store' });
        if (!active) return;
        if (res.ok) {
          router.replace('/overview');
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
  }, [router]);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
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
      router.replace('/overview');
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
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 420,
          background: '#ffffff',
          border: '1px solid #e5e7eb',
          borderRadius: 12,
          padding: '28px 24px',
          boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
        }}
      >
        <div style={{ marginBottom: 20 }}>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 700, letterSpacing: 0.4, color: '#6b7280' }}>
            LOGIN
          </p>
          <h1 style={{ margin: '6px 0 10px', fontSize: 24, lineHeight: 1.25, color: '#111827' }}>
            WMS Inventory Control — CV. EPIC & PT. GEA
          </h1>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span style={badge('#EA580C')}>CV. EPIC</span>
            <span style={badge('#1D4ED8')}>PT. GEA</span>
          </div>
        </div>

        <p style={{ marginTop: 0, marginBottom: 18, fontSize: 14, color: '#4b5563' }}>
          Login untuk melihat ringkasan operasional lintas entitas.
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

        <p style={{ margin: '16px 0 0', fontSize: 12, color: '#6b7280' }}>
          Akses dibatasi untuk akun WMS yang aktif.
        </p>
      </div>
    </main>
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
