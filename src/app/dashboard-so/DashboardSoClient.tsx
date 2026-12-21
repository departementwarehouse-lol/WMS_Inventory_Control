'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import AppShell from '@/components/AppShell';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import { ToastBanner } from '@/components/ui/ToastBanner';

type SessionUser = { id: number; username: string; namaLengkap: string; role: string };
type SoRow = {
  entity: 'EPIC' | 'GEA';
  id: number;
  periode: string;
  tanggalSo: string;
  kodeBarang: string;
  namaBarang: string;
  stokSistem: number;
  stokFisik: number;
  selisih: number;
  statusRekonsiliasi: string;
  alasanSelisih: string;
  pic: string;
};
type Summary = { totalRows: number; pendingApproval: number; approved: number; akurasi: number; totalSelisihFisik: number };

function thisMonthWita() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${y}-${m}`;
}
function fmtNum(n: number) { return Number.isFinite(n) ? n.toLocaleString('id-ID', { maximumFractionDigits: 2 }) : '0'; }
function fmtPct(n: number) { return `${(Number.isFinite(n) ? n : 0).toLocaleString('id-ID', { maximumFractionDigits: 2 })}%`; }

export default function DashboardSoClient({ user }: { user: SessionUser }) {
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
  const k = summary ?? { totalRows: rows.length, pendingApproval: 0, approved: 0, akurasi: 0, totalSelisihFisik: 0 };

  return (
    <AppShell user={user} activeModule="dashboard-so" pageTitle="Monitoring SO" pageSubtitle="Pemantauan Stock Opname lintas entitas (read-only).">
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
                  <button key={opt.key} type="button" onClick={() => setEntity(opt.key)} style={{ ...chipBtn, borderColor: entity === opt.key ? '#0f172a' : '#d1d5db', background: entity === opt.key ? '#0f172a' : '#fff', color: entity === opt.key ? '#fff' : '#374151' }}>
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
          <a href={entity === 'EPIC' ? '/epic?tab=opname' : entity === 'GEA' ? '/gea?tab=opname' : '/epic?tab=opname'} className="wms-btn" style={{ minHeight: 38, padding: '8px 12px', textDecoration: 'none' }}>
            Buka Halaman Opname
          </a>
        </div>
      </section>

      <section style={{ marginTop: 16 }}>
        <div style={kpiGrid}>
          <Kpi label="Total Sesi/Baris SO" value={fmtNum(k.totalRows)} color="#0f172a" />
          <Kpi label="Pending Approval" value={fmtNum(k.pendingApproval)} color="#B45309" />
          <Kpi label="Approved" value={fmtNum(k.approved)} color="#047857" />
          <Kpi label="Akurasi SO" value={fmtPct(k.akurasi)} color="#1D4ED8" />
          <Kpi label="Total Selisih Fisik (Qty)" value={fmtNum(k.totalSelisihFisik)} color="#B91C1C" />
        </div>
      </section>

      <section style={{ ...panel, marginTop: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 14, fontWeight: 800, color: '#0f172a' }}>Tabel Pemantauan SO</h2>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: '#64748b' }}>{loading ? 'Memuat data...' : `Menampilkan ${rows.length} baris SO periode ${periode}`}</p>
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
                <th style={th}>Analisa Penyebab (SPV)</th>
                <th style={th}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {paged.length === 0 ? (
                <tr><td style={td} colSpan={10}><span style={{ color: '#6b7280' }}>{loading ? 'Memuat data...' : 'Belum ada data SO untuk filter ini.'}</span></td></tr>
              ) : paged.map((r) => {
                const status = String(r.statusRekonsiliasi || '').toUpperCase();
                const isApproved = ['APPROVED', 'SELESAI', 'DONE', 'RECONCILED'].includes(status);
                const isPending = ['OPEN', 'PENDING', 'PENDING_APPROVAL'].includes(status);
                return (
                  <tr key={`${r.entity}-${r.id}`}>
                    <td style={td}>{r.tanggalSo || '-'}</td>
                    <td style={td}><span style={entityPill(r.entity)}>{r.entity}</span></td>
                    <td style={{ ...td, fontWeight: 600 }}>{r.kodeBarang}</td>
                    <td style={{ ...td, whiteSpace: 'normal', minWidth: 180 }}>{r.namaBarang || '-'}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(r.stokSistem)}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(r.stokFisik)}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: r.selisih === 0 ? '#64748b' : r.selisih < 0 ? '#B91C1C' : '#047857' }}>{fmtNum(r.selisih)}</td>
                    <td style={td}>
                      <span style={{ display:'inline-block', padding:'3px 10px', borderRadius:999, fontSize:11, fontWeight:800, color: isApproved ? '#047857' : isPending ? '#B45309' : '#475569', background: isApproved ? '#ecfdf5' : isPending ? '#fffbeb' : '#f8fafc', border: `1px solid ${isApproved ? '#bbf7d0' : isPending ? '#fde68a' : '#e2e8f0'}` }}>
                        {status || 'OPEN'}
                      </span>
                    </td>
                    <td style={{ ...td, whiteSpace: 'normal', minWidth: 200 }}>{r.alasanSelisih || <span style={{ color: '#94a3b8' }}>-</span>}</td>
                    <td style={td}>
                      <a href={`/${r.entity.toLowerCase()}?tab=opname`} className="wms-btn" style={{ minHeight: 30, padding: '5px 10px', fontSize: 11, textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}>Detail Opname</a>
                    </td>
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

function Kpi({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div style={panel}>
      <div style={{ fontSize: 11, color: '#64748b', fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.3 }}>{label}</div>
      <div style={{ marginTop: 6, fontSize: 24, fontWeight: 800, color, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums' }}>{value}</div>
    </div>
  );
}

const panel: React.CSSProperties = { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 16 };
const kpiGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 };
const label: React.CSSProperties = { fontSize: 12, color: '#4b5563', fontWeight: 600, marginBottom: 6 };
const labelWrap: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600 };
const input: React.CSSProperties = { minHeight: 38, padding: '8px 10px', borderRadius: 10, border: '1px solid #D7DFE8', fontSize: 13, background: '#fff' };
const chipBtn: React.CSSProperties = { minHeight: 34, padding: '6px 12px', borderRadius: 999, border: '1px solid #d1d5db', background: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer' };
const table: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 13, minWidth: 980 };
const th: React.CSSProperties = { textAlign: 'left', padding: '10px 10px', borderBottom: '1px solid #e5e7eb', color: '#64748b', fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '10px 10px', borderBottom: '1px solid #f1f5f9', color: '#1F2937', verticalAlign: 'top', whiteSpace: 'nowrap' };

function entityPill(entity: 'EPIC' | 'GEA'): React.CSSProperties {
  const isEpic = entity === 'EPIC';
  return { display: 'inline-block', padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 800, color: isEpic ? '#C2410C' : '#1D4ED8', background: isEpic ? '#FFF7ED' : '#EFF6FF', border: `1px solid ${isEpic ? '#FED7AA' : '#BFDBFE'}` };
}
