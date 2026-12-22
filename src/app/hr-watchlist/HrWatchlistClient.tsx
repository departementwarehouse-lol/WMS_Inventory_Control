'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import AppShell from '@/components/AppShell';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import DialogModal from '@/components/ui/DialogModal';
import { ToastBanner } from '@/components/ui/ToastBanner';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';

type SessionUser = {
  id: number;
  username: string;
  namaLengkap: string;
  role: string;
};

type MasterOutletOption = {
  kodeOutlet: string;
  namaOutlet: string;
  kotaKab: string | null;
};

type HrRowBase = {
  id: number;
  kodeOutlet: string;
  namaOutlet: string;
  kotaKab: string | null;
  tanggalMonitoring: string | null;
  statusPemantauan: string;
  catatan: string | null;
  updatedBy: string | null;
  updatedAt: string;
};

type HrEval = {
  isCompleted: boolean;
  dispatchedSkuCount: number;
  matchedSkuCodes: string[];
  totalDispatchRows: number;
};

type HrRow = HrRowBase & { evaluation?: HrEval };

type ApiListResponse = {
  ok: boolean;
  error?: string;
  rows?: Array<HrRow & { evaluation?: HrEval }>;
  summary?: { total: number; aktif: number; selesai: number; completed100: number; incomplete: number };
  from?: 'EPIC' | 'GEA' | 'ALL';
};

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'Semua Status' },
  { value: 'AKTIF', label: 'Aktif' },
  { value: 'SELESAI', label: 'Selesai' },
] as const;

type StatusFilter = (typeof STATUS_OPTIONS)[number]['value'];

function getTodayWitaIso(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '1970';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export default function HrWatchlistClient({
  user,
  outletOptions,
  initialFrom = 'ALL',
}: {
  user: SessionUser | null;
  outletOptions: MasterOutletOption[];
  initialFrom?: 'EPIC' | 'GEA' | 'ALL';
}) {
  const isLoggedIn = !!user;
  const role = String(user?.role || '').trim().toUpperCase();
  const isSpv = role === 'SPV';

  const [rows, setRows] = useState<HrRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [from, setFrom] = useState<'EPIC' | 'GEA' | 'ALL'>(initialFrom);
  const [summary, setSummary] = useState<{ total: number; aktif: number; selesai: number; completed100: number; incomplete: number } | null>(null);

  const [kodeOutlet, setKodeOutlet] = useState('');
  const [namaOutlet, setNamaOutlet] = useState('');
  const [kotaKab, setKotaKab] = useState('');
  const [tanggalMonitoring, setTanggalMonitoring] = useState(getTodayWitaIso());
  const [statusPemantauan, setStatusPemantauan] = useState<'AKTIF' | 'SELESAI'>('AKTIF');
  const [catatan, setCatatan] = useState('');
  const [saving, setSaving] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<HrRow | null>(null);
  const [page, setPage] = useState(1);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (q.trim()) params.set('q', q.trim());
      if (from) params.set('from', from);
      const res = await fetch(`/api/hr-watchlist?${params.toString()}`, { cache: 'no-store' });
      const json = (await res.json()) as ApiListResponse;
      if (!res.ok || !json.ok) {
        setError(json.error || 'Gagal memuat data HR Watchlist.');
        setRows([]);
        setSummary(null);
        return;
      }
      setRows(Array.isArray(json.rows) ? json.rows : []);
      setSummary(json.summary ?? null);
    } catch {
      setError('Tidak dapat terhubung ke server.');
      setRows([]);
      setSummary(null);
    } finally {
      setLoading(false);
    }
  }, [q, statusFilter, from]);

  useEffect(() => {
    void load();
  }, [load]);

  const counts = useMemo(() => {
    if (summary) return { aktif: summary.aktif, selesai: summary.selesai, total: summary.total, completed100: summary.completed100, incomplete: summary.incomplete };
    let aktif = 0;
    let selesai = 0;
    let completed100 = 0;
    for (const r of rows) {
      const s = String(r.statusPemantauan || '').toUpperCase();
      if (s === 'SELESAI') selesai += 1;
      else aktif += 1;
      if (r.evaluation?.isCompleted) completed100 += 1;
    }
    return { aktif, selesai, total: rows.length, completed100, incomplete: rows.length - completed100 };
  }, [rows, summary]);
  useEffect(() => { setPage(1); }, [q, statusFilter, rows.length]);
  const pagedRows = paginate(rows, page, 10);

  const outletSelectOptions = useMemo<SearchableOption[]>(() => {
    return outletOptions.map((o) => ({
      value: o.kodeOutlet,
      label: `${o.kodeOutlet} — ${o.namaOutlet}`,
      subLabel: o.kotaKab ? `Wilayah ${o.kotaKab}` : undefined,
      keywords: `${o.namaOutlet} ${o.kodeOutlet} ${o.kotaKab || ''}`,
    }));
  }, [outletOptions]);

  function onSelectOutlet(value: string) {
    setKodeOutlet(value);
    const found = outletOptions.find((o) => o.kodeOutlet === value);
    if (found) {
      setNamaOutlet(found.namaOutlet);
      setKotaKab(found.kotaKab || '');
    } else if (!value) {
      setNamaOutlet('');
      setKotaKab('');
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setNotice(null);
    setError(null);
    if (!kodeOutlet.trim()) {
      setError('Pilih outlet terlebih dahulu.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/hr-watchlist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kodeOutlet,
          namaOutlet,
          kotaKab,
          tanggalMonitoring,
          statusPemantauan,
          catatan,
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Gagal menyimpan data.');
        return;
      }
      setNotice('Cabang pemantauan berhasil disimpan.');
      setKodeOutlet('');
      setNamaOutlet('');
      setKotaKab('');
      setCatatan('');
      setStatusPemantauan('AKTIF');
      setTanggalMonitoring(getTodayWitaIso());
      await load();
    } catch {
      setError('Tidak dapat terhubung ke server.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus(row: HrRow) {
    const next = String(row.statusPemantauan).toUpperCase() === 'AKTIF' ? 'SELESAI' : 'AKTIF';
    setBusyKey(row.kodeOutlet);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/hr-watchlist', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kodeOutlet: row.kodeOutlet, statusPemantauan: next }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Gagal memperbarui status.');
        return;
      }
      setNotice(`Status ${row.namaOutlet} diubah menjadi ${next}.`);
      await load();
    } catch {
      setError('Tidak dapat terhubung ke server.');
    } finally {
      setBusyKey(null);
    }
  }

  function requestDelete(row: HrRow) {
    setDeleteTarget(row);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const row = deleteTarget;
    setBusyKey(row.kodeOutlet);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch(`/api/hr-watchlist?kodeOutlet=${encodeURIComponent(row.kodeOutlet)}`, { method: 'DELETE' });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !json.ok) {
        setError(json.error || 'Gagal menghapus data.');
        return;
      }
      setNotice(`${row.namaOutlet} dihapus dari watchlist.`);
      setDeleteTarget(null);
      await load();
    } catch {
      setError('Tidak dapat terhubung ke server.');
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <AppShell
      user={user}
      activeModule="hr-watchlist"
      pageTitle="HR Watchlist Cabang Baru"
      pageSubtitle={isLoggedIn ? 'Pantau cabang baru dalam pemantauan HR.' : 'Akses publik read-only untuk tim HR.'}
    >

      {error && <div style={{ marginTop: 12 }}><ToastBanner tone="error" message={error} onClose={() => setError(null)} /></div>}
      {notice && <div style={{ marginTop: 12 }}><ToastBanner tone="success" message={notice} onClose={() => setNotice(null)} /></div>}

      <section style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 700 }}>Entitas Evaluasi:</span>
          {(['ALL','EPIC','GEA'] as const).map((opt) => (
            <button key={opt} type="button" onClick={() => setFrom(opt)} style={{ ...secondaryBtn, minHeight: 34, padding: '6px 12px', borderColor: from===opt ? 'var(--text-main)' : 'var(--border-strong)', background: from===opt ? 'var(--text-main)' : 'var(--surface)', color: from===opt ? 'var(--surface)' : 'var(--text-muted)' }}>
              {opt === 'ALL' ? 'GABUNGAN' : opt === 'EPIC' ? 'CV EPIC' : 'PT GEA'}
            </button>
          ))}
        </div>
        <div style={kpiGrid}>
          <div style={panelStyle}>
            <div style={kpiLabel}>Cabang Aktif</div>
            <div style={{ ...kpiValue, color: '#D97706' }}>{counts.aktif}</div>
          </div>
          <div style={panelStyle}>
            <div style={kpiLabel}>Selesai (Watchlist)</div>
            <div style={{ ...kpiValue, color: 'var(--success)' }}>{counts.selesai}</div>
          </div>
          <div style={panelStyle}>
            <div style={kpiLabel}>Kelengkapan 100%</div>
            <div style={{ ...kpiValue, color: 'var(--success)' }}>{counts.completed100}</div>
          </div>
          <div style={panelStyle}>
            <div style={kpiLabel}>Belum Lengkap</div>
            <div style={{ ...kpiValue, color: 'var(--danger)' }}>{counts.incomplete}</div>
          </div>
          <div style={panelStyle}>
            <div style={kpiLabel}>Total Tampil</div>
            <div style={{ ...kpiValue, color: 'var(--text-main)' }}>{counts.total}</div>
          </div>
        </div>
      </section>

      {isSpv && (
        <section style={{ ...panelStyle, marginTop: 16 }}>
          <h2 style={sectionTitle}>Tambah / Perbarui Cabang Pemantauan</h2>
          <form onSubmit={handleCreate} style={formGrid}>
            <label style={labelStyle}>
              Outlet (Master Outlet)
              <SearchableSelect
                value={kodeOutlet}
                onChange={(v) => onSelectOutlet(v)}
                onSelectOption={(opt) => {
                  const found = outletOptions.find((o) => o.kodeOutlet === opt?.value);
                  if (found) {
                    setKodeOutlet(found.kodeOutlet);
                    setNamaOutlet(found.namaOutlet);
                    setKotaKab(found.kotaKab || '');
                  } else if (!opt) {
                    // manual clear handled by onChange
                  }
                }}
                options={outletSelectOptions}
                placeholder="Cari kode / nama outlet / wilayah..."
                required
              />
            </label>
            <label style={labelStyle}>
              Nama Outlet
              <input value={namaOutlet} onChange={(e) => setNamaOutlet(e.target.value)} style={inputStyle} placeholder="Otomatis dari master outlet" />
            </label>
            <label style={labelStyle}>
              Kota/Kab
              <input value={kotaKab} onChange={(e) => setKotaKab(e.target.value)} style={inputStyle} placeholder="Otomatis dari master outlet" />
            </label>
            <label style={labelStyle}>
              Tgl Monitoring
              <input type="date" value={tanggalMonitoring} onChange={(e) => setTanggalMonitoring(e.target.value)} style={inputStyle} />
            </label>
            <label style={labelStyle}>
              Status
              <select value={statusPemantauan} onChange={(e) => setStatusPemantauan(e.target.value as 'AKTIF' | 'SELESAI')} style={inputStyle}>
                <option value="AKTIF">AKTIF</option>
                <option value="SELESAI">SELESAI</option>
              </select>
            </label>
            <label style={{ ...labelStyle, gridColumn: '1 / -1' }}>
              Catatan
              <input value={catatan} onChange={(e) => setCatatan(e.target.value)} style={inputStyle} placeholder="Catatan pemantauan (opsional)" />
            </label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <button type="submit" style={primaryBtn} disabled={saving}>{saving ? 'Menyimpan...' : 'Simpan / Update'}</button>
              <button type="button" style={secondaryBtn} onClick={() => { setKodeOutlet(''); setNamaOutlet(''); setKotaKab(''); setCatatan(''); setStatusPemantauan('AKTIF'); setTanggalMonitoring(getTodayWitaIso()); }}>
                Reset
              </button>
            </div>
          </form>
          {outletOptions.length === 0 && (
            <p style={{ marginTop: 10, fontSize: 12, color: '#D97706' }}>
              Daftar master outlet belum tersedia. Pastikan data master_outlet sudah diisi.
            </p>
          )}
        </section>
      )}

      <section style={{ ...panelStyle, marginTop: 16 }}>
        <div style={toolbarStyle}>
          <div>
            <h2 style={{ ...sectionTitle, margin: 0 }}>Daftar Cabang Pemantauan</h2>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: 'var(--text-subtle)' }}>
              {loading ? 'Memuat data...' : `Menampilkan ${rows.length} cabang`}
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={labelStyle}>
              Cari
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Kode / nama / kota / catatan"
                style={{ ...inputStyle, minWidth: 220 }}
              />
            </label>
            <label style={labelStyle}>
              Status
              <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} style={inputStyle}>
                {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <button type="button" style={secondaryBtn} onClick={() => void load()} disabled={loading}>
              {loading ? 'Memuat...' : 'Refresh'}
            </button>
          </div>
        </div>

        <div style={{ overflowX: 'auto', marginTop: 12 }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={thStyle}>Kode Outlet</th>
                <th style={thStyle}>Nama Outlet</th>
                <th style={thStyle}>Kota/Kab</th>
                <th style={thStyle}>Tgl Monitoring</th>
                <th style={thStyle}>Status</th>
                <th style={thStyle}>Evaluasi SKU (28 SKU)</th>
                <th style={thStyle}>Catatan</th>
                {isSpv && <th style={thStyle}>Aksi (SPV)</th>}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td style={tdStyle} colSpan={isSpv ? 8 : 7}>
                    <span style={{ color: 'var(--text-subtle)' }}>{loading ? 'Memuat data...' : 'Belum ada data watchlist untuk filter ini.'}</span>
                  </td>
                </tr>
              ) : (
                pagedRows.map((row) => {
                  const isAktif = String(row.statusPemantauan).toUpperCase() === 'AKTIF';
                  const busy = busyKey === row.kodeOutlet;
                  return (
                    <tr key={row.kodeOutlet}>
                      <td style={tdStyle}><span style={monoStyle}>{row.kodeOutlet}</span></td>
                      <td style={tdStyle}>{row.namaOutlet}</td>
                      <td style={tdStyle}>{row.kotaKab || '-'}</td>
                      <td style={tdStyle}>{row.tanggalMonitoring || '-'}</td>
                      <td style={tdStyle}>
                        <span style={statusPill(isAktif)}>{isAktif ? 'AKTIF' : 'SELESAI'}</span>
                      </td>
                      <td style={tdStyle}>
                        {row.evaluation?.isCompleted ? (
                          <span style={{ display:'inline-block', padding:'3px 10px', borderRadius:999, fontSize:11, fontWeight:800, color:'var(--success)', background:'#ecfdf5', border:'1px solid #bbf7d0' }}>100% Lengkap</span>
                        ) : (
                          <div>
                            <span style={{ display:'inline-block', padding:'3px 10px', borderRadius:999, fontSize:11, fontWeight:800, color:'#D97706', background:'var(--surface)beb', border:'1px solid #fde68a' }}>Belum Lengkap</span>
                            <div style={{ marginTop:4, fontSize:10, color:'var(--text-subtle)' }}>{row.evaluation ? `${row.evaluation.dispatchedSkuCount} SKU terkirim` : 'Evaluasi belum tersedia'}</div>
                          </div>
                        )}
                      </td>
                      <td style={{ ...tdStyle, minWidth: 180 }}>{row.catatan || '-'}</td>
                      {isSpv && (
                        <td style={tdStyle}>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button type="button" style={smallBtn} disabled={busy} onClick={() => void handleToggleStatus(row)}>
                              {busy ? '...' : (isAktif ? 'Selesai' : 'Aktifkan')}
                            </button>
                            <button type="button" style={smallDangerBtn} disabled={busy} onClick={() => requestDelete(row)}>
                              Hapus
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <TablePagination total={rows.length} page={page} pageSize={10} onPageChange={setPage} />
      </section>

      <DialogModal
        open={!!deleteTarget}
        title="Hapus Cabang dari Watchlist"
        description={deleteTarget ? `Yakin ingin menghapus ${deleteTarget.namaOutlet} (${deleteTarget.kodeOutlet}) dari HR Watchlist?` : undefined}
        confirmLabel="Ya, Hapus"
        cancelLabel="Batal"
        danger
        busy={busyKey === deleteTarget?.kodeOutlet}
        onClose={() => { if (busyKey !== deleteTarget?.kodeOutlet) setDeleteTarget(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </AppShell>
  );
}

function statusPill(active: boolean): React.CSSProperties {
  return {
    display: 'inline-block',
    padding: '3px 10px',
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 700,
    color: active ? '#D97706' : 'var(--success)',
    background: active ? '#FEF3C7' : '#D1FAE5',
    border: `1px solid ${active ? '#FCD34D' : '#6EE7B7'}`,
    whiteSpace: 'nowrap',
  };
}

const pageStyle: React.CSSProperties = { maxWidth: 1280, margin: '0 auto', padding: '20px 16px 40px' };
const headerStyle: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start', padding: '18px 20px', background: 'var(--surface)', border: '1px solid var(--border-subtle)', borderRadius: 12 };
const eyebrowStyle: React.CSSProperties = { margin: 0, fontSize: 12, fontWeight: 700, color: 'var(--text-subtle)', letterSpacing: 0.4 };
const titleStyle: React.CSSProperties = { margin: '4px 0 6px', fontSize: 28, lineHeight: 1.2, color: 'var(--text-main)' };
const subStyle: React.CSSProperties = { margin: 0, fontSize: 13, color: 'var(--text-muted)' };
const loginBtnStyle: React.CSSProperties = { display: 'inline-block', padding: '9px 14px', borderRadius: 8, border: '1px solid var(--text-main)', background: 'var(--text-main)', color: 'var(--surface)', textDecoration: 'none', fontSize: 13, fontWeight: 700, whiteSpace: 'nowrap' };
const userBadgeStyle: React.CSSProperties = { display: 'inline-block', padding: '6px 10px', borderRadius: 999, border: '1px solid var(--border-strong)', background: 'var(--surface-muted)', color: 'var(--text-muted)', fontSize: 12, fontWeight: 700 };
const navStyle: React.CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 };
const navLink: React.CSSProperties = { display: 'inline-block', padding: '8px 12px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text-muted)', textDecoration: 'none', fontSize: 13, fontWeight: 600 };
const navLinkActive: React.CSSProperties = { ...navLink, border: '1px solid var(--text-main)', color: 'var(--text-main)', background: 'var(--surface-muted)' };
const panelStyle: React.CSSProperties = { background: 'var(--surface)', border: '1px solid rgba(226,232,240,0.75)', borderRadius: 16, padding: 18, boxShadow: '0 2px 8px rgba(15,23,42,0.04)' };
const kpiGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 };
const kpiLabel: React.CSSProperties = { fontSize: 12, color: 'var(--text-subtle)', fontWeight: 600 };
const kpiValue: React.CSSProperties = { marginTop: 6, fontSize: 28, fontWeight: 800, lineHeight: 1.1 };
const sectionTitle: React.CSSProperties = { margin: '0 0 10px', fontSize: 16, color: 'var(--text-main)' };
const formGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, alignItems: 'end' };
const toolbarStyle: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' };
const labelStyle: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 };
const inputStyle: React.CSSProperties = { padding: '9px 10px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--surface)', fontSize: 13, color: 'var(--text-main)', minWidth: 0 };
const primaryBtn: React.CSSProperties = { padding: '10px 14px', borderRadius: 8, border: '1px solid var(--text-main)', background: 'var(--text-main)', color: 'var(--surface)', fontSize: 13, fontWeight: 700, cursor: 'pointer' };
const secondaryBtn: React.CSSProperties = { padding: '10px 14px', borderRadius: 8, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text-muted)', fontSize: 13, fontWeight: 600, cursor: 'pointer' };
const smallBtn: React.CSSProperties = { padding: '6px 10px', borderRadius: 7, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text-muted)', fontSize: 12, fontWeight: 600, cursor: 'pointer' };
const smallDangerBtn: React.CSSProperties = { ...smallBtn, border: '1px solid #fecaca', color: 'var(--danger)', background: 'var(--surface)5f5' };
const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'separate', borderSpacing: '0 6px', fontSize: 13 };
const thStyle: React.CSSProperties = { textAlign: 'left', padding: '8px 14px', borderBottom: 'none', color: 'var(--text-subtle)', fontWeight: 700, whiteSpace: 'nowrap', fontSize: 11, letterSpacing: '0.05em', textTransform: 'uppercase' };
const tdStyle: React.CSSProperties = { padding: '14px 14px', borderBottom: 'none', background: 'var(--surface)', color: 'var(--text-muted)', verticalAlign: 'middle', boxShadow: '0 1px 3px rgba(15,23,42,0.03)' };
const monoStyle: React.CSSProperties = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', fontSize: 12 };
const errorBox: React.CSSProperties = { marginTop: 12, padding: '10px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: 'var(--danger)', fontSize: 13 };
const noticeBox: React.CSSProperties = { marginTop: 12, padding: '10px 12px', borderRadius: 8, background: '#ecfdf5', border: '1px solid #a7f3d0', color: 'var(--success)', fontSize: 13 };
