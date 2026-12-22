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
    AMAN: { bg: '#EDF7F1', fg: '#4E8A67', bd: 'transparent' },
    MENIPIS: { bg: '#FBF4E6', fg: '#B07A2E', bd: 'transparent' },
    HABIS: { bg: '#F3F4F6', fg: '#7B8088', bd: 'transparent' },
    MINUS: { bg: '#FBECEC', fg: '#D96C6C', bd: 'transparent' },
    DELIVERED: { bg: '#EDF7F1', fg: '#4E8A67', bd: 'transparent' },
    COMPLETED: { bg: '#EDF7F1', fg: '#4E8A67', bd: 'transparent' },
    APPROVED: { bg: '#EDF7F1', fg: '#4E8A67', bd: 'transparent' },
    PASSED: { bg: '#EDF7F1', fg: '#4E8A67', bd: 'transparent' },
    DISPATCHED: { bg: '#EEF4FB', fg: '#4F78B8', bd: 'transparent' },
    PICKED: { bg: '#FBF1EC', fg: '#C96A3A', bd: 'transparent' },
    DRAFT: { bg: '#F3F4F6', fg: '#6B7280', bd: 'transparent' },
    ON_PROGRESS: { bg: '#FBF1EC', fg: '#C96A3A', bd: 'transparent' },
    PARTIAL: { bg: '#FBF4E6', fg: '#B07A2E', bd: 'transparent' },
    PENDING: { bg: '#FEF3C7', fg: '#92400E', bd: 'transparent' },
    OPEN: { bg: '#FBF1EC', fg: '#C96A3A', bd: 'transparent' },
    PENDING_APPROVAL: { bg: '#FFF7ED', fg: '#C2410C', bd: 'transparent' },
    CANCELLED: { bg: '#FBECEC', fg: '#D96C6C', bd: 'transparent' },
    REJECTED: { bg: '#FBECEC', fg: '#D96C6C', bd: 'transparent' },
  };
  const c = map[s] || { bg: '#F3F4F6', fg: '#6B7280', bd: 'transparent' };
  return (
    <span style={{ display: 'inline-block', padding: '5px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: c.fg, background: c.bg, border: `1px solid ${c.bd}` }}>
      {s || '-'}
    </span>
  );
}

export const panel: React.CSSProperties = { background: '#FFFFFF', border: '1px solid rgba(226,232,240,0.75)', borderRadius: 16, padding: 18, boxShadow: '0 2px 8px rgba(15, 23, 42, 0.04)' };
export const h3: React.CSSProperties = { margin: '0 0 10px', fontSize: 15, color: '#1F2937' };
export const kpiGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 };
export const formGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 };
export const controlLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 5, fontSize: 12, color: '#64748B', fontWeight: 600 };
export const inputStyle: React.CSSProperties = { padding: '9px 14px', borderRadius: 12, border: '1px solid #D7DFE8', background: '#fff', fontSize: 13, color: '#1F2937', minWidth: 0, minHeight: 38, height: 38, outline: 'none' };
export const buttonPrimary = (color: string): React.CSSProperties => ({ padding: '9px 14px', borderRadius: 10, border: `1px solid ${color}`, background: color, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', minHeight: 38 });
export const buttonGhost: React.CSSProperties = { padding: '9px 14px', borderRadius: 10, border: '1px solid #D7DFE8', background: '#fff', color: '#475569', fontSize: 13, fontWeight: 600, cursor: 'pointer', minHeight: 38 };
export const smallBtn = (color: string): React.CSSProperties => ({ padding: '6px 10px', borderRadius: 8, border: `1px solid ${color}`, background: '#fff', color, fontSize: 12, fontWeight: 700, cursor: 'pointer', minHeight: 32 });
export const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'separate', borderSpacing: '0 6px', fontSize: 13 };
export const th: React.CSSProperties = { textAlign: 'left', padding: '8px 14px', borderBottom: 'none', color: '#64748B', fontWeight: 700, whiteSpace: 'nowrap', fontSize: 11, letterSpacing: '0.05em', textTransform: 'uppercase' as const, background: 'transparent' };
export const td: React.CSSProperties = { padding: '14px 14px', borderBottom: 'none', background: '#FFFFFF', color: '#334155', verticalAlign: 'middle', whiteSpace: 'nowrap', boxShadow: '0 1px 3px rgba(15,23,42,0.03)' };

export function entityColor(entity: 'EPIC' | 'GEA') {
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
