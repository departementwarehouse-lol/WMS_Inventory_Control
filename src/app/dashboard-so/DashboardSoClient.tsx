'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import AppShell from '@/components/AppShell';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import { ToastBanner } from '@/components/ui/ToastBanner';
import ExportGsheetButton from '@/components/ui/ExportGsheetButton';

type SessionUser = { id: number; username: string; namaLengkap: string; role: string };
type SoRow = {
  entity: 'EPIC' | 'GEA';
  id?: number;
  periode: string;
  tanggalSo: string;
  kodeBarang: string;
  namaBarang: string;
  stokSistem: number;
  stokFisik: number;
  selisih: number;
  statusRekonsiliasi: string;
  hasDiscrepancy?: boolean;
  alasanSelisih?: string;
  pic?: string;
  picDiscrep?: string;
  tanggalDiscrep?: string | null;
  picApprove?: string;
  tanggalApprove?: string | null;
};
type Summary = {
  totalRows: number;
  open?: number;
  pending?: number;
  pendingApproval: number;
  discrepancy?: number;
  approved: number;
  rejected?: number;
  cancelled?: number;
  countedValid?: number;
  matched?: number;
  accuracyPct?: number;
  akurasi: number;
  qtyAccuracyPct?: number;
  totalStokSistemCounted?: number;
  totalAbsSelisihCounted?: number;
  totalSelisihFisik: number;
};

function thisMonthWita() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${y}-${m}`;
}
function fmtNum(n: number) { return Number.isFinite(n) ? n.toLocaleString('id-ID', { maximumFractionDigits: 2 }) : '0'; }
function fmtPct(n: number) { return `${(Number.isFinite(n) ? n : 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })}%`; }

export default function DashboardSoClient({ user }: { user: SessionUser | null }) {
  const isPublic = !user;
  const [entity, setEntity] = useState<'ALL' | 'EPIC' | 'GEA'>('ALL');
  const [periode, setPeriode] = useState(thisMonthWita());
  const [rows, setRows] = useState<SoRow[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ entity, periode });
      const res = await fetch(`/api/monitoring-so?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok || !json.ok) {
        setRows([]);
        setSummary(null);
        setError(json.error || 'Gagal memuat data Monitoring SO.');
        return;
      }
      setRows(Array.isArray(json.rows) ? json.rows : []);
      setSummary(json.summary ?? null);
    } catch {
      setRows([]);
      setSummary(null);
      setError('Tidak dapat terhubung ke server.');
    } finally {
      setLoading(false);
    }
  }, [entity, periode]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setPage(1); }, [entity, periode, rows.length]);

  const paged = useMemo(() => paginate(rows, page, 10), [rows, page]);
  const k = summary ?? { totalRows: rows.length, open: 0, pending: 0, pendingApproval: 0, discrepancy: 0, approved: 0, rejected: 0, cancelled: 0, countedValid: 0, matched: 0, accuracyPct: 0, akurasi: 0, qtyAccuracyPct: 0, totalStokSistemCounted: 0, totalAbsSelisihCounted: 0, totalSelisihFisik: 0 };
  const accuracyPct = Number(k.accuracyPct ?? k.akurasi ?? 0);
  const qtyAccuracyPct = Number(k.qtyAccuracyPct ?? 0);

  return (
    <AppShell user={user} activeModule="dashboard-so" pageTitle="Monitoring SO" pageSubtitle={isPublic ? 'Akses publik read-only Monitoring Stock Opname lintas entitas.' : 'Pemantauan Stock Opname lintas entitas (read-only).'}>
      {error && <div style={{ marginTop: 12 }}><ToastBanner tone="error" message={error} onClose={() => setError(null)} /></div>}

      <section style={{ ...panel, marginTop: 16 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div>
              <div style={label}>Entitas</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {([
                  { key: 'ALL', label: 'GABUNGAN' },
                  { key: 'EPIC', label: 'CV EPIC' },
                  { key: 'GEA', label: 'PT GEA' },
                ] as const).map((opt) => (
                  <button key={opt.key} type="button" onClick={() => setEntity(opt.key)} style={{ ...chipBtn, borderColor: entity === opt.key ? 'var(--text-main)' : 'var(--border-strong)', background: entity === opt.key ? 'var(--text-main)' : 'var(--surface)', color: entity === opt.key ? 'var(--surface)' : 'var(--text-muted)' }}>
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <label style={labelWrap}>
              Periode (Bulan)
              <input type="month" value={periode} onChange={(e) => setPeriode(e.target.value)} style={input} />
            </label>
            <button type="button" className="wms-btn" style={{ minHeight: 38, padding: '8px 12px' }} onClick={() => void load()} disabled={loading}>{loading ? 'Memuat...' : 'Refresh'}</button>
          </div>
          {!isPublic && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <ExportGsheetButton
                entity={entity}
                report="monitoring_so"
                filters={{ periode, month: periode }}
                disabled={loading}
                className="wms-btn"
                style={{ minHeight: 38, padding: '8px 12px' }}
              />
              <a href={entity === 'EPIC' ? '/epic?tab=opname' : entity === 'GEA' ? '/gea?tab=opname' : '/epic?tab=opname'} className="wms-btn" style={{ minHeight: 38, padding: '8px 12px', textDecoration: 'none' }}>
                Buka Halaman Opname
              </a>
            </div>
          )}
        </div>
      </section>

      <section style={{ marginTop: 16 }}>
        <div style={kpiGrid}>
          <Kpi label="Total Sesi/Baris SO" value={fmtNum(k.totalRows)} color="var(--text-main)" />
          <Kpi label="Open (Belum Dihitung)" value={fmtNum(k.open ?? 0)} color="#1D4ED8" />
          <Kpi label="Pending Review" value={fmtNum(k.pending ?? k.pendingApproval ?? 0)} color="#D97706" />
          <Kpi label="Discrepancy" value={fmtNum(k.discrepancy ?? 0)} color="var(--danger)" />
          <Kpi label="Approved" value={fmtNum(k.approved)} color="var(--success)" />
          <Kpi label="AKURASI SO (SKU)" value={fmtPct(accuracyPct)} color="#0B419C" sub={`${fmtNum(Number(k.matched ?? 0))} baris cocok / ${fmtNum(Number(k.countedValid ?? 0))} baris terhitung`} />
          <Kpi label="AKURASI QTY (UNIT)" value={fmtPct(qtyAccuracyPct)} color="#059669" sub={`Selisih ${fmtNum(Number(k.totalAbsSelisihCounted ?? k.totalSelisihFisik ?? 0))} / ${fmtNum(Number(k.totalStokSistemCounted ?? 0))} unit sistem`} />
          <Kpi label="Total Selisih Fisik (Qty)" value={fmtNum(k.totalSelisihFisik)} color="var(--danger)" />
        </div>
      </section>

      <section style={{ ...panel, marginTop: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>Tabel Pemantauan SO</h2>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-subtle)' }}>{loading ? 'Memuat data...' : `Menampilkan ${rows.length} baris SO periode ${periode}`}</p>
          </div>
        </div>

        <div style={{ overflowX: 'auto', marginTop: 12 }}>
          <table style={table}>
            <thead>
              <tr>
                <th style={th}>Tanggal SO</th>
                <th style={th}>Entitas</th>
                <th style={th}>Kode Barang</th>
                <th style={th}>Nama Barang</th>
                <th style={{ ...th, textAlign: 'right' }}>Stok Sistem</th>
                <th style={{ ...th, textAlign: 'right' }}>Stok Fisik</th>
                <th style={{ ...th, textAlign: 'right' }}>Selisih</th>
                <th style={th}>Status Rekonsiliasi</th>
                {!isPublic && (
                  <>
                    <th style={th}>PIC Discrep</th>
                    <th style={th}>PIC Approve</th>
                    <th style={th}>Analisa Penyebab (SPV)</th>
                    <th style={th}>Aksi</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {paged.length === 0 ? (
                <tr><td style={td} colSpan={isPublic ? 8 : 12}><span style={{ color: 'var(--text-subtle)' }}>{loading ? 'Memuat data...' : 'Belum ada data SO untuk filter ini.'}</span></td></tr>
              ) : paged.map((r, idx) => {
                const status = String(r.statusRekonsiliasi || '').toUpperCase();
                const isApproved = ['APPROVED', 'SELESAI', 'DONE', 'RECONCILED'].includes(status);
                const isPending = ['PENDING', 'PENDING_APPROVAL'].includes(status);
                const isOpen = status === 'OPEN';
                const isDiscrepancy = status === 'DISCREPANCY';
                const badgeTone = isDiscrepancy
                  ? { color: '#B91C1C', background: '#FEF2F2', border: '1px solid #FECACA' }
                  : isApproved
                    ? { color: 'var(--success)', background: '#ecfdf5', border: '1px solid #bbf7d0' }
                    : isPending
                      ? { color: '#B45309', background: '#FEF3C7', border: '1px solid #FDE68A' }
                      : isOpen
                        ? { color: '#1D4ED8', background: '#EFF6FF', border: '1px solid #BFDBFE' }
                        : { color: 'var(--text-muted)', background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)' };
                return (
                  <tr key={`${r.entity}-${r.id ?? `${idx}-${r.tanggalSo}-${r.kodeBarang}`}`}>
                    <td style={td}>{r.tanggalSo || '-'}</td>
                    <td style={td}><span style={entityPill(r.entity)}>{r.entity}</span></td>
                    <td style={{ ...td, fontWeight: 600 }}>{r.kodeBarang}</td>
                    <td style={{ ...td, whiteSpace: 'normal', minWidth: 180 }}>{r.namaBarang || '-'}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(r.stokSistem)}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(r.stokFisik)}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: r.selisih === 0 ? 'var(--text-subtle)' : r.selisih < 0 ? 'var(--danger)' : 'var(--success)' }}>{fmtNum(r.selisih)}</td>
                    <td style={td}>
                      <span style={{ display: 'inline-block', padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 800, ...badgeTone }}>
                        {status || 'OPEN'}
                      </span>
                    </td>
                    {!isPublic && (
                      <>
                        <td style={{ ...td, fontWeight: r.picDiscrep ? 700 : 400, color: r.picDiscrep ? '#B91C1C' : 'var(--text-subtle)' }}>{r.picDiscrep || '-'}</td>
                        <td style={{ ...td, fontWeight: r.picApprove ? 700 : 400, color: r.picApprove ? 'var(--success)' : 'var(--text-subtle)' }}>{r.picApprove || '-'}</td>
                        <td style={{ ...td, whiteSpace: 'normal', minWidth: 200 }}>{r.alasanSelisih || <span style={{ color: 'var(--text-subtle)' }}>-</span>}</td>
                        <td style={td}>
                          <a href={`/${r.entity.toLowerCase()}?tab=opname`} className="wms-btn" style={{ minHeight: 30, padding: '5px 10px', fontSize: 11, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>Detail Opname</a>
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <TablePagination total={rows.length} page={page} pageSize={10} onPageChange={setPage} />
      </section>
    </AppShell>
  );
}

function Kpi({ label, value, color, sub }: { label: string; value: string; color: string; sub?: string }) {
  return (
    <div style={panel}>
      <div style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.3 }}>{label}</div>
      <div style={{ marginTop: 6, fontSize: 24, fontWeight: 800, color, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
      {sub ? <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-subtle)', lineHeight: 1.4 }}>{sub}</div> : null}
    </div>
  );
}

const panel: React.CSSProperties = { background: 'var(--surface)', border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 16 };
const kpiGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 };
const label: React.CSSProperties = { fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, marginBottom: 6 };
const labelWrap: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 };
const input: React.CSSProperties = { minHeight: 38, padding: '8px 10px', borderRadius: 10, border: '1px solid var(--border-strong)', fontSize: 13, background: 'var(--surface)' };
const chipBtn: React.CSSProperties = { minHeight: 34, padding: '6px 12px', borderRadius: 999, border: '1px solid var(--border-strong)', background: 'var(--surface)', fontSize: 12, fontWeight: 700, cursor: 'pointer' };
const table: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 980 };
const th: React.CSSProperties = { textAlign: 'left', padding: '10px 10px', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-subtle)', fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '10px 10px', borderBottom: '1px solid var(--surface-muted)', color: 'var(--text-main)', verticalAlign: 'top', whiteSpace: 'nowrap' };

function entityPill(entity: 'EPIC' | 'GEA'): React.CSSProperties {
  const isEpic = entity === 'EPIC';
  return { display: 'inline-block', padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 800, color: isEpic ? '#D97706' : '#0B419C', background: isEpic ? 'var(--brand-soft)' : 'var(--brand-soft)', border: `1px solid ${isEpic ? 'var(--brand-border)' : 'var(--brand-border)'}` };
}
