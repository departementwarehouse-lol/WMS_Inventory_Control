'use client';

import { useMemo, useState } from 'react';
import type {
  DashboardAccuracyMonth,
  DashboardAnalyticsPayload,
  DashboardOutflowMonth,
  WarehouseEntity,
} from './types';
import { panel } from './shared';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function fmtQty(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}

function fmtRupiah(n: number): string {
  if (!Number.isFinite(n)) return 'Rp 0';
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(n);
}

function fmtCompact(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} M`;
  if (abs >= 1_000_000) return `${(n / 1_000_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;
  if (abs >= 1_000) return `${(n / 1_000).toLocaleString('id-ID', { maximumFractionDigits: 1 })} rb`;
  return n.toLocaleString('id-ID', { maximumFractionDigits: 0 });
}

function fmtPct(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '—';
  return `${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}%`;
}

function MetricCard({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  accent: string;
}) {
  return (
    <div style={{ ...panel, padding: '12px 14px', minWidth: 0, borderRadius: 10, boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)', borderTop: '2.5px solid ' + accent }}>
      <div style={{ fontSize: 10.5, letterSpacing: '0.04em', color: 'var(--text-subtle)', fontWeight: 700, textTransform: 'uppercase' }}>{label}</div>
      <div style={{ marginTop: 6, fontSize: 20, fontWeight: 700, color: 'var(--text-main)', lineHeight: 1.15, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
        {value}
      </div>
      {sub ? <div style={{ marginTop: 4, fontSize: 10.5, color: 'var(--text-subtle)', fontWeight: 600 }}>{sub}</div> : null}
    </div>
  );
}

function ChartCard({
  title,
  subtitle,
  right,
  children,
}: {
  title: string;
  subtitle: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div style={{ ...panel, minWidth: 0 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap', marginBottom: 9 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>{title}</div>
          <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 2 }}>{subtitle}</div>
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

const CHART_W = 720;
const CHART_H = 240;
const PAD = { left: 58, right: 16, top: 18, bottom: 34 };
const PLOT_W = CHART_W - PAD.left - PAD.right;
const PLOT_H = CHART_H - PAD.top - PAD.bottom;
const MONTH_STEP = PLOT_W / 12;

function OutflowChart({ data, color }: { data: DashboardOutflowMonth[]; color: string }) {
  const [mode, setMode] = useState<'nilai' | 'qty'>('nilai');
  const rows = useMemo(() => (Array.isArray(data) ? data : []), [data]);
  const values = rows.map((d) => (mode === 'nilai' ? toNum(d.nilai) : toNum(d.qty)));
  const maxVal = Math.max(0, ...values);
  const safeMax = maxVal > 0 ? maxVal : 1;
  const hasData = maxVal > 0;
  const barColor = 'var(--brand-primary, ' + color + ')';
  const barW = Math.min(30, MONTH_STEP * 0.58);

  const toggleBtn = (value: 'nilai' | 'qty', label: string) => {
    const active = mode === value;
    return (
      <button
        key={value}
        type="button"
        onClick={() => setMode(value)}
        style={{
          minHeight: 28,
          padding: '4px 10px',
          borderRadius: 6,
          border: 'none',
          background: active ? 'var(--surface)' : 'transparent',
          color: active ? 'var(--brand-primary)' : 'var(--text-muted)',
          boxShadow: active ? '0 1px 2px rgba(15, 23, 42, 0.08)' : 'none',
          fontSize: 11,
          fontWeight: 700,
          cursor: 'pointer',
        }}
      >
        {label}
      </button>
    );
  };

  return (
    <ChartCard
      title="Grafik Outbound Tahunan (Jan–Des)"
      subtitle={mode === 'nilai' ? 'Nilai pengeluaran (Qty × HPP master barang)' : 'Qty pengeluaran (PICKED / DISPATCHED / DELIVERED)'}
      right={<div style={{ display: 'flex', gap: 2, padding: 2, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', borderRadius: 8 }}>{toggleBtn('nilai', 'Nilai (Rp)')}{toggleBtn('qty', 'Qty')}</div>}
    >
      {!hasData ? (
        <div style={{ border: '1px dashed var(--border-subtle)', borderRadius: 12, padding: '28px 14px', textAlign: 'center', color: 'var(--text-subtle)', fontSize: 12, background: 'var(--surface-muted)' }}>
          Belum ada data outbound pada tahun ini.
        </div>
      ) : null}
      <div style={{ overflowX: 'auto' }}>
        <svg
          viewBox={`0 0 ${CHART_W} ${CHART_H}`}
          role="img"
          aria-label="Grafik outbound bulanan Januari sampai Desember"
          preserveAspectRatio="xMidYMid meet"
          style={{ width: '100%', minWidth: 480, height: 'auto', display: 'block' }}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((p) => {
            const y = PAD.top + PLOT_H * (1 - p);
            return (
              <g key={`grid-${p}`}>
                <line x1={PAD.left} y1={y} x2={PAD.left + PLOT_W} y2={y} stroke="var(--border-subtle)" strokeWidth={1} strokeDasharray={p === 0 ? undefined : '4 4'} />
                <text x={PAD.left - 8} y={y + 3.5} textAnchor="end" fontSize={10.5} fill="var(--text-subtle)">
                  {fmtCompact(hasData ? maxVal * p : 0)}
                </text>
              </g>
            );
          })}
          <line x1={PAD.left} y1={PAD.top + PLOT_H} x2={PAD.left + PLOT_W} y2={PAD.top + PLOT_H} stroke="var(--border-strong)" strokeWidth={1} />
          {rows.map((d, i) => {
            const val = mode === 'nilai' ? toNum(d.nilai) : toNum(d.qty);
            const h = hasData ? (val / safeMax) * PLOT_H : 0;
            const x = PAD.left + i * MONTH_STEP + (MONTH_STEP - barW) / 2;
            const y = PAD.top + PLOT_H - h;
            const label = d.bulan || String(d.bulanKe || i + 1);
            return (
              <g key={d.periode || d.bulanKe || i}>
                <rect x={x} y={y} width={barW} height={Math.max(0, h)} rx={4} fill={barColor} opacity={0.86}>
                  <title>{`${label}: ${fmtQty(toNum(d.qty))} qty · ${fmtRupiah(toNum(d.nilai))}`}</title>
                </rect>
                <text x={x + barW / 2} y={CHART_H - 11} textAnchor="middle" fontSize={10.5} fill="var(--text-subtle)">
                  {label.slice(0, 3)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </ChartCard>
  );
}

function AccuracyChart({ data }: { data: DashboardAccuracyMonth[] }) {
  const rows = useMemo(() => (Array.isArray(data) ? data : []), [data]);
  const validCount = rows.filter((d) => d.akurasi !== null && Number.isFinite(Number(d.akurasi))).length;

  const segments = useMemo(() => {
    const segs: Array<Array<{ x: number; y: number; label: string; akurasi: number }>> = [];
    let current: Array<{ x: number; y: number; label: string; akurasi: number }> = [];
    rows.forEach((d, i) => {
      if (d.akurasi === null || d.akurasi === undefined || !Number.isFinite(Number(d.akurasi))) {
        if (current.length > 0) segs.push(current);
        current = [];
        return;
      }
      const val = Math.min(100, Math.max(0, Number(d.akurasi)));
      const x = PAD.left + i * MONTH_STEP + MONTH_STEP / 2;
      const y = PAD.top + PLOT_H * (1 - val / 100);
      current.push({ x, y, label: d.bulan || String(d.bulanKe || i + 1), akurasi: val });
    });
    if (current.length > 0) segs.push(current);
    return segs;
  }, [rows]);

  if (validCount === 0) {
    return (
      <ChartCard title="Grafik Akurasi Stock Opname Tahunan (Jan–Des)" subtitle="Akurasi = 1 − (Σ|selisih| ÷ Σ stok sistem) × 100%">
        <div style={{ border: '1px dashed var(--border-subtle)', borderRadius: 12, padding: '28px 14px', textAlign: 'center', color: 'var(--text-subtle)', fontSize: 12, background: 'var(--surface-muted)' }}>
          Belum ada data Stock Opname APPROVED pada tahun ini.
        </div>
      </ChartCard>
    );
  }

  return (
    <ChartCard title="Grafik Akurasi Stock Opname Tahunan (Jan–Des)" subtitle="Akurasi = 1 − (Σ|selisih| ÷ Σ stok sistem) × 100% (skala 0–100%)">
      <div style={{ overflowX: 'auto' }}>
        <svg
          viewBox={`0 0 ${CHART_W} ${CHART_H}`}
          role="img"
          aria-label="Grafik akurasi stock opname bulanan Januari sampai Desember"
          preserveAspectRatio="xMidYMid meet"
          style={{ width: '100%', minWidth: 480, height: 'auto', display: 'block' }}
        >
          {[0, 25, 50, 75, 100].map((tick) => {
            const y = PAD.top + PLOT_H * (1 - tick / 100);
            return (
              <g key={`acc-grid-${tick}`}>
                <line x1={PAD.left} y1={y} x2={PAD.left + PLOT_W} y2={y} stroke="var(--border-subtle)" strokeWidth={1} strokeDasharray={tick === 0 ? undefined : '4 4'} />
                <text x={PAD.left - 8} y={y + 3.5} textAnchor="end" fontSize={10.5} fill="var(--text-subtle)">
                  {tick}%
                </text>
              </g>
            );
          })}
          <line x1={PAD.left} y1={PAD.top + PLOT_H} x2={PAD.left + PLOT_W} y2={PAD.top + PLOT_H} stroke="var(--border-strong)" strokeWidth={1} />
          {rows.map((d, i) => {
            const x = PAD.left + i * MONTH_STEP + MONTH_STEP / 2;
            const label = d.bulan || String(d.bulanKe || i + 1);
            return (
              <text key={`acc-x-${d.periode || i}`} x={x} y={CHART_H - 11} textAnchor="middle" fontSize={10.5} fill="var(--text-subtle)">
                {label.slice(0, 3)}
              </text>
            );
          })}
          {segments.map((seg, si) => {
            if (seg.length < 2) return null;
            const path = seg.map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
            return <path key={`acc-seg-${si}`} d={path} fill="none" stroke="var(--brand-secondary, #047857)" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />;
          })}
          {segments.flat().map((p, idx) => (
            <g key={`acc-pt-${p.label}-${idx}`}>
              <circle cx={p.x} cy={p.y} r={4.3} fill="var(--surface)" stroke="var(--brand-secondary, #047857)" strokeWidth={2.3}>
                <title>{`${p.label}: ${fmtPct(p.akurasi)}`}</title>
              </circle>
              <text x={p.x} y={Math.max(PAD.top - 3, p.y - 8)} textAnchor="middle" fontSize={9.5} fontWeight={700} fill="var(--brand-secondary, #047857)">
                {fmtPct(p.akurasi)}
              </text>
            </g>
          ))}
        </svg>
      </div>
    </ChartCard>
  );
}

export default function DashboardTab({
  entity,
  color,
  busy,
  data,
  year,
  onYearChange,
  onReload,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  data: DashboardAnalyticsPayload | null;
  year: string;
  onYearChange: (year: string) => void;
  onReload: () => void;
}) {
  const currentYear = new Date().getFullYear();
  const yearOptions = useMemo(() => {
    const set = new Set<number>([currentYear - 2, currentYear - 1, currentYear, currentYear + 1]);
    const yNum = Number(year);
    if (Number.isFinite(yNum) && yNum >= 2000 && yNum <= 2100) set.add(yNum);
    return Array.from(set).sort((a, b) => b - a);
  }, [currentYear, year]);

  const entityName = entity === 'EPIC' ? 'CV. EPIC' : 'PT. GEA';
  const inbound = data?.inboundPembelian ?? { totalQty: 0, totalNilai: 0 };
  const outbound = data?.outboundPengeluaran ?? { totalQty: 0, totalNilai: 0 };
  const accuracy = data?.stockOpnameAccuracy ?? null;
  const stockAvailable = data?.stockAvailable ?? null;
  const qtyProyeksi = stockAvailable?.totalQtyProyeksi ?? 0;
  const sisaStok = stockAvailable?.totalSisaStok ?? 0;
  const persenAvailable = stockAvailable?.persen ?? null;
  const availableSub = qtyProyeksi > 0
    ? `Sisa stok ${fmtQty(sisaStok)} ÷ proyeksi ${fmtQty(qtyProyeksi)}${stockAvailable?.persenAktual != null && stockAvailable.persenAktual > 100 ? ` (aktual ${fmtPct(stockAvailable.persenAktual)})` : ''}`
    : 'Belum ada data proyeksi tahun ini';

  return (
    <section style={{ marginTop: 14, display: 'grid', gap: 12 }}>
      <div style={{ ...panel, padding: '10px 14px', borderRadius: 12, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>Dashboard Analitik Gudang</div>
          <span style={{ fontSize: 10, fontWeight: 800, color: 'var(--brand-primary, ' + color + ')', background: 'var(--brand-soft, #fff7ed)', border: '1px solid var(--brand-border, #fed7aa)', borderRadius: 999, padding: '2px 8px' }}>
            {entityName}
          </span>
          {busy ? <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>Memuat…</span> : null}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-subtle)', fontWeight: 600 }}>
            Tahun
            <select
              className="wms-input"
              value={year}
              onChange={(e) => onYearChange(e.target.value)}
              style={{ width: 110, minHeight: 32, height: 32, padding: '4px 10px', borderRadius: 8 }}
            >
              {yearOptions.map((y) => (
                <option key={y} value={String(y)}>{y}</option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="wms-btn"
            onClick={onReload}
            disabled={busy}
            style={{ minHeight: 32, height: 32, padding: '4px 10px', borderRadius: 8, borderColor: color, color }}
          >
            ↻ Muat Ulang
          </button>
        </div>
      </div>

      {!data && busy ? (
        <div style={{ ...panel, padding: '36px 16px', textAlign: 'center', color: 'var(--text-subtle)', fontSize: 13 }}>
          Memuat analitik dashboard gudang…
        </div>
      ) : !data ? (
        <div style={{ ...panel, padding: '36px 16px', textAlign: 'center', color: 'var(--text-subtle)', fontSize: 13 }}>
          Data analitik belum tersedia. Klik Muat Ulang untuk mencoba lagi.
        </div>
      ) : (
        <>
          <div className="wms-kpi-grid-6">
            <MetricCard label="INBOUND PEMBELIAN (QTY)" value={fmtQty(toNum(inbound.totalQty))} sub="Qty lolos QC (semua produk)" accent={color} />
            <MetricCard label="INBOUND PEMBELIAN (NILAI)" value={fmtRupiah(toNum(inbound.totalNilai))} sub="Qty lolos QC × harga beli / HPP" accent={color} />
            <MetricCard label="OUTBOUND PENGELUARAN (QTY)" value={fmtQty(toNum(outbound.totalQty))} sub="PICKED / DISPATCHED / DELIVERED" accent="var(--brand-secondary)" />
            <MetricCard label="OUTBOUND PENGELUARAN (NILAI)" value={fmtRupiah(toNum(outbound.totalNilai))} sub="Qty keluar × HPP master barang" accent="var(--brand-secondary)" />
            <MetricCard label="AKURASI STOCK OPNAME" value={fmtPct(accuracy)} sub="1 − (Σ|selisih| ÷ Σ stok sistem)" accent={accuracy === null ? 'var(--text-subtle)' : accuracy >= 98 ? '#059669' : accuracy >= 95 ? '#D97706' : '#DC2626'} />
            <MetricCard label="STOCK AVAILABLE (PROYEKSI)" value={fmtPct(persenAvailable)} sub={availableSub} accent={persenAvailable === null ? 'var(--text-subtle)' : persenAvailable >= 75 ? '#059669' : persenAvailable >= 50 ? '#D97706' : '#DC2626'} />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(330px, 1fr))', gap: 12 }}>
            <OutflowChart data={data.outboundBulanan ?? []} color={color} />
            <AccuracyChart data={data.stockOpnameBulanan ?? []} />
          </div>
        </>
      )}
    </section>
  );
}
