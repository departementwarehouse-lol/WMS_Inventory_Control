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

export function KpiCard({ label, value, accent }: { label: string; value: number | string; accent: string }) {
  return (
    <div style={{ ...panel, padding: 14 }}>
      <div style={{ fontSize: 12, color: '#6b7280', fontWeight: 600 }}>{label}</div>
      <div style={{ marginTop: 6, fontSize: 26, fontWeight: 800, color: accent }}>{value}</div>
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const s = (status || '').toUpperCase();
  const map: Record<string, { bg: string; fg: string; bd: string }> = {
    AMAN: { bg: '#ecfdf5', fg: '#047857', bd: '#a7f3d0' },
    MENIPIS: { bg: '#fffbeb', fg: '#b45309', bd: '#fde68a' },
    HABIS: { bg: '#f3f4f6', fg: '#6b7280', bd: '#d1d5db' },
    MINUS: { bg: '#FEF2F2', fg: '#DC2626', bd: '#fecaca' },
    DELIVERED: { bg: '#ecfdf5', fg: '#047857', bd: '#a7f3d0' },
    COMPLETED: { bg: '#ecfdf5', fg: '#047857', bd: '#a7f3d0' },
    APPROVED: { bg: '#ecfdf5', fg: '#047857', bd: '#a7f3d0' },
    PASSED: { bg: '#ecfdf5', fg: '#047857', bd: '#a7f3d0' },
    DISPATCHED: { bg: '#eff6ff', fg: '#1d4ed8', bd: '#bfdbfe' },
    PICKED: { bg: '#fff7ed', fg: '#c2410c', bd: '#fed7aa' },
    DRAFT: { bg: '#f3f4f6', fg: '#374151', bd: '#d1d5db' },
    ON_PROGRESS: { bg: '#fff7ed', fg: '#c2410c', bd: '#fed7aa' },
    PARTIAL: { bg: '#fffbeb', fg: '#b45309', bd: '#fde68a' },
    OPEN: { bg: '#fff7ed', fg: '#c2410c', bd: '#fed7aa' },
    CANCELLED: { bg: '#fef2f2', fg: '#b91c1c', bd: '#fecaca' },
    REJECTED: { bg: '#fef2f2', fg: '#b91c1c', bd: '#fecaca' },
  };
  const c = map[s] || { bg: '#f3f4f6', fg: '#374151', bd: '#d1d5db' };
  return (
    <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: c.fg, background: c.bg, border: `1px solid ${c.bd}` }}>
      {s || '-'}
    </span>
  );
}

export const panel: React.CSSProperties = { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 16 };
export const h3: React.CSSProperties = { margin: '0 0 10px', fontSize: 15, color: '#111827' };
export const kpiGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 };
export const formGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 };
export const controlLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600 };
export const inputStyle: React.CSSProperties = { padding: '9px 10px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', fontSize: 13, color: '#111827', minWidth: 0, minHeight: 40 };
export const buttonPrimary = (color: string): React.CSSProperties => ({ padding: '10px 14px', borderRadius: 8, border: `1px solid ${color}`, background: color, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', minHeight: 40 });
export const buttonGhost: React.CSSProperties = { padding: '10px 14px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', color: '#374151', fontSize: 13, fontWeight: 600, cursor: 'pointer', minHeight: 40 };
export const smallBtn = (color: string): React.CSSProperties => ({ padding: '6px 10px', borderRadius: 7, border: `1px solid ${color}`, background: '#fff', color, fontSize: 12, fontWeight: 700, cursor: 'pointer', minHeight: 34 });
export const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 13 };
export const th: React.CSSProperties = { textAlign: 'left', padding: '10px 8px', borderBottom: '1px solid #d1d5db', color: '#374151', fontWeight: 700, whiteSpace: 'nowrap' };
export const td: React.CSSProperties = { padding: '9px 8px', borderBottom: '1px solid #f3f4f6', color: '#111827', verticalAlign: 'top', whiteSpace: 'nowrap' };

export function entityColor(entity: 'EPIC' | 'GEA') {
  return entity === 'EPIC' ? '#EA580C' : '#1D4ED8';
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
