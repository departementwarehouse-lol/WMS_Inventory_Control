'use client';

import type React from 'react';

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={controlLabel}>
      <span>{label}</span>
      {children}
    </label>
  );
}

export function KpiCard({
  label,
  value,
  accent,
  sub,
  compact = false,
  className,
}: {
  label: string;
  value: string | number;
  accent?: string;
  sub?: string;
  compact?: boolean;
  className?: string;
}) {
  const accentColor = accent || 'var(--brand-primary)';
  return (
    <div
      className={className}
      style={{
        padding: compact ? '10px 12px' : '12px 14px',
        minWidth: 0,
        borderRadius: 10,
        background: compact ? 'var(--surface-muted)' : 'var(--surface)',
        border: '1px solid var(--border-subtle)',
        borderTop: `${compact ? 2 : 2.5}px solid ${accentColor}`,
        boxShadow: compact ? 'none' : '0 1px 2px rgba(15, 23, 42, 0.04)',
        color: 'var(--text-main)',
      }}
    >
      <div style={{ fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--text-subtle)' }}>{label}</div>
      <div style={{ marginTop: 4, fontSize: compact ? 18 : 20, fontWeight: 700, color: 'var(--text-main)', fontVariantNumeric: 'tabular-nums', lineHeight: 1.15, overflowWrap: 'anywhere' }}>{value}</div>
      {sub ? <div style={{ marginTop: 4, fontSize: 10.5, fontWeight: 600, color: 'var(--text-subtle)' }}>{sub}</div> : null}
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const s = (status || '').toUpperCase();
  const map: Record<string, { bg: string; fg: string; bd: string }> = {
    AMAN: { bg: '#EDF7F1', fg: '#4E8A67', bd: 'transparent' },
    MENIPIS: { bg: '#FBF4E6', fg: '#B07A2E', bd: 'transparent' },
    HABIS: { bg: 'var(--surface-muted)', fg: 'var(--text-muted)', bd: 'var(--border-subtle)' },
    MINUS: { bg: '#FBECEC', fg: '#D96C6C', bd: 'transparent' },
    DELIVERED: { bg: '#EDF7F1', fg: '#4E8A67', bd: 'transparent' },
    COMPLETED: { bg: '#EDF7F1', fg: '#4E8A67', bd: 'transparent' },
    APPROVED: { bg: '#EDF7F1', fg: '#4E8A67', bd: 'transparent' },
    PASSED: { bg: '#EDF7F1', fg: '#4E8A67', bd: 'transparent' },
    DISPATCHED: { bg: '#EEF4FB', fg: '#4F78B8', bd: 'transparent' },
    PICKED: { bg: '#FBF1EC', fg: '#C96A3A', bd: 'transparent' },
    DRAFT: { bg: 'var(--surface-muted)', fg: 'var(--text-muted)', bd: 'var(--border-subtle)' },
    ON_PROGRESS: { bg: '#FBF1EC', fg: '#C96A3A', bd: 'transparent' },
    PARTIAL: { bg: '#FBF4E6', fg: '#B07A2E', bd: 'transparent' },
    PENDING: { bg: '#FEF3C7', fg: '#92400E', bd: 'transparent' },
    OPEN: { bg: '#FBF1EC', fg: '#C96A3A', bd: 'transparent' },
    PENDING_APPROVAL: { bg: 'var(--brand-soft)', fg: 'var(--brand-primary)', bd: 'var(--brand-border)' },
    CANCELLED: { bg: '#FBECEC', fg: '#D96C6C', bd: 'transparent' },
    REJECTED: { bg: '#FBECEC', fg: '#D96C6C', bd: 'transparent' },
  };
  const c = map[s] || { bg: 'var(--surface-muted)', fg: 'var(--text-muted)', bd: 'var(--border-subtle)' };
  return (
    <span style={{ display: 'inline-block', padding: '5px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: c.fg, background: c.bg, border: `1px solid ${c.bd}` }}>
      {s || '-'}
    </span>
  );
}

export const panel: React.CSSProperties = { background: 'var(--surface)', border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 14, boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)', color: 'var(--text-main)' };
export const h3: React.CSSProperties = { margin: '0 0 10px', fontSize: 15, color: 'var(--text-main)' };
export const kpiGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 };
export const formGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 };
export const controlLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: 'var(--text-subtle)', fontWeight: 600 };
export const inputStyle: React.CSSProperties = { padding: '5px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--surface)', fontSize: 13, color: 'var(--text-main)', minWidth: 0, minHeight: 34, height: 34 };
export const buttonPrimary = (color: string): React.CSSProperties => ({ padding: '5px 12px', borderRadius: 8, border: `1px solid ${color}`, background: color, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', minHeight: 34, height: 34 });
export const buttonGhost: React.CSSProperties = { padding: '5px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text-muted)', fontSize: 13, fontWeight: 600, cursor: 'pointer', minHeight: 34, height: 34 };
export const smallBtn = (color: string): React.CSSProperties => ({ padding: '6px 10px', borderRadius: 'var(--radius-sm)', border: `1px solid ${color}`, background: 'var(--surface)', color, fontSize: 12, fontWeight: 700, cursor: 'pointer', minHeight: 32 });
export const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'separate', borderSpacing: '0 2px', fontSize: 13 };
export const th: React.CSSProperties = { textAlign: 'left', padding: '8px 12px', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-subtle)', fontWeight: 700, whiteSpace: 'nowrap', fontSize: 11, letterSpacing: '0.05em', textTransform: 'uppercase' as const, background: 'transparent' };
export const td: React.CSSProperties = { padding: '10px 12px', borderTop: '1px solid var(--border-subtle)', background: 'var(--surface)', color: 'var(--text-main)', verticalAlign: 'middle', whiteSpace: 'nowrap' };

export function entityColor(entity: 'EPIC' | 'GEA' | 'ANEMONE') {
  return entity === 'EPIC' ? '#EA3A15' : entity === 'GEA' ? '#0B419C' : '#23A8C1';
}
export function entityLabel(entity: 'EPIC' | 'GEA') {
  return entity === 'EPIC' ? 'CV. EPIC' : 'PT. GEA';
}
export function thisMonthWita() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${y}-${m}`;
}

export function todayWitaIso() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export function monthRange(month: string): { start: string; end: string } {
  const [yStr, mStr] = month.split('-');
  const year = Number(yStr);
  const m = Number(mStr);
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { start: `${year}-${mm}-01`, end: `${year}-${mm}-${String(lastDay).padStart(2, '0')}` };
}
