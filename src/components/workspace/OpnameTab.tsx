'use client';

import { useMemo, useState } from 'react';
import TablePagination from '@/components/ui/TablePagination';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import type { OpnameCounts, OpnameItem, OpnameKpi, OpnamePagination, StockItem, WarehouseEntity, WorkspaceUser } from './types';
import type { TabularRow } from '@/lib/import-export';
import { downloadCsv, downloadXlsx } from '@/lib/import-export';
import ImportModal from './ImportModal';
import { Field, StatusPill, buttonGhost, buttonPrimary, formGrid, inputStyle, panel, smallBtn, tableStyle, td, th, thisMonthWita, todayWitaIso } from './shared';

type OpnameForm = { periode: string; tanggalSo: string; kodeBarang: string; stokFisik: string; alasanSelisih: string };
type View = 'menu' | 'perintah' | 'input' | 'approval' | 'riwayat';
type IconName = 'order' | 'input' | 'approval' | 'history';

const MENU: Array<{ key: View; label: string; desc: string; icon: IconName }> = [
  { key: 'perintah', label: 'Perintah SO', desc: 'Buat jadwal/perintah SO baru (manual atau import).', icon: 'order' },
  { key: 'input', label: 'Input SO', desc: 'Input/ubah stok fisik & catatan lapangan untuk baris OPEN/PENDING.', icon: 'input' },
  { key: 'approval', label: 'Hasil SO & Approval', desc: 'Review selisih, re-sync sistem, approve, atau batalkan.', icon: 'approval' },
  { key: 'riwayat', label: 'Riwayat & Rekap SO', desc: 'Arsip APPROVED/CANCELLED dengan filter dan export.', icon: 'history' },
];

const VIEW_TITLE: Record<Exclude<View, 'menu'>, string> = {
  perintah: 'Perintah SO',
  input: 'Input SO',
  approval: 'Hasil SO & Approval',
  riwayat: 'Riwayat & Rekap SO',
};

function OpnameIcon({ name, size = 20 }: { name: IconName; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (name) {
    case 'order':
      return <svg {...common}><path d="M9 4h6l1 2h2v14H6V6h2l1-2Z" /><path d="M9 11h6M9 15h4" /></svg>;
    case 'input':
      return <svg {...common}><path d="M4 20h16" /><path d="m14.5 4.5 5 5L8 21H3v-5L14.5 4.5Z" /><path d="m12 7 5 5" /></svg>;
    case 'approval':
      return <svg {...common}><path d="M9 4h6l1 2h2v14H6V6h2l1-2Z" /><path d="m9 13 2 2 4-5" /></svg>;
    case 'history':
      return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
  }
}

const CAUSE_CATEGORIES = [
  'Salah Hitung',
  'Salah Input Inbound/DO',
  'Barang Rusak/Hilang',
  'Beda Kemasan',
  'Retur Belum Tercatat',
  'Lainnya',
] as const;

function parseCause(raw: string | null | undefined): { kategori: string; analisa: string } {
  const s = String(raw ?? '').trim();
  for (const kategori of CAUSE_CATEGORIES) {
    if (s.startsWith(`[${kategori}]`)) {
      return { kategori, analisa: s.slice(kategori.length + 2).trim() };
    }
  }
  return { kategori: '', analisa: s };
}

function fmtNum(n: number) {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}

export default function OpnameTab({
  entity, color, busy, rows, periode, onPeriodeChange, onSearch, postJson, pushToast, setBusy, onReload, user, stockOptions,
  kpi, counts, statusFilter, onStatusChange, allDates, onAllDates, query, onQueryChange, pagination, onPageChange, onImport,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  rows: OpnameItem[];
  periode: string;
  onPeriodeChange: (v: string) => void;
  onSearch: () => void;
  postJson: (url: string, method: string, body: any) => Promise<any>;
  pushToast: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  setBusy: (v: boolean) => void;
  onReload: () => Promise<void>;
  user: WorkspaceUser;
  stockOptions: StockItem[];
  kpi: OpnameKpi;
  counts: OpnameCounts;
  statusFilter: string;
  onStatusChange: (v: string) => void;
  allDates: boolean;
  onAllDates: () => void;
  query: string;
  onQueryChange: (v: string) => void;
  pagination: OpnamePagination | null;
  onPageChange: (page: number) => void;
  onImport: (rows: TabularRow[]) => Promise<{ success: number; failed: number; errors?: string[] }>;
}) {
  const viewer = String(user?.role || '').toUpperCase() === 'VIEWER';
  const manager = ['SPV', 'SUPERVISOR', 'HOD', 'SUPER_ADMIN'].includes(String(user?.role || '').toUpperCase());
  const entityLabel = entity === 'EPIC' ? 'CV EPIC' : 'PT GEA';
  const apiBase = `/api/warehouse/${entity.toLowerCase()}/opname`;

  const [view, setView] = useState<View>('menu');
  const [openCreate, setOpenCreate] = useState(false);
  const [form, setForm] = useState<OpnameForm>({ periode: periode || thisMonthWita(), tanggalSo: todayWitaIso(), kodeBarang: '', stokFisik: '', alasanSelisih: '' });
  const [approveModal, setApproveModal] = useState<{ row: OpnameItem; kategori: string; analisa: string } | null>(null);
  const [cancelModal, setCancelModal] = useState<{ row: OpnameItem; reason: string } | null>(null);
  const [editModal, setEditModal] = useState<{ row: OpnameItem; stokFisik: string; alasanSelisih: string } | null>(null);
  const [filterOpen, setFilterOpen] = useState(false);
  const [draftPeriod, setDraftPeriod] = useState(periode);
  const [draftStatus, setDraftStatus] = useState(statusFilter);
  const [draftQuery, setDraftQuery] = useState(query);
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'perintah' | 'hasil'>('perintah');
  const [actionBusy, setActionBusy] = useState(false);

  const skuOptions = useMemo<SearchableOption[]>(
    () => stockOptions.map((s) => ({
      value: s.kodeBarang,
      label: `${s.kodeBarang} — ${s.namaBarang}`,
      subLabel: `Stok Sistem: ${s.saldo} ${s.satuan || 'Pcs'}`,
      keywords: `${s.namaBarang} ${s.kodeBarang}`,
    })),
    [stockOptions]
  );

  function openView(next: View) {
    setView(next);
    if (next === 'riwayat') onStatusChange('APPROVED');
    else onStatusChange('OPEN');
  }

  async function submitOpname(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await postJson(apiBase, 'POST', { ...form, periode: form.periode || periode, stokFisik: Number(form.stokFisik) });
      pushToast('success', 'Perintah SO berhasil dibuat (OPEN). Stok sistem dihitung server.');
      setForm({ periode, tanggalSo: todayWitaIso(), kodeBarang: '', stokFisik: '', alasanSelisih: '' });
      setOpenCreate(false);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setBusy(false); }
  }

  async function submitEdit() {
    if (!editModal) return;
    setActionBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { id: editModal.row.id, action: 'EDIT', stokFisik: Number(editModal.stokFisik), alasanSelisih: editModal.alasanSelisih });
      pushToast('success', `SO #${editModal.row.id} diperbarui.`);
      setEditModal(null);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setActionBusy(false); }
  }

  async function submitResync(row: OpnameItem) {
    setActionBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { id: row.id, action: 'RESYNC' });
      pushToast('success', `Stok sistem SO #${row.id} di-sync ulang.`);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setActionBusy(false); }
  }

  async function submitApprove() {
    if (!approveModal) return;
    if (!approveModal.kategori) { pushToast('error', 'Kategori penyebab selisih wajib dipilih sebelum approve.'); return; }
    const analisa = approveModal.analisa.trim();
    if (!analisa) { pushToast('error', 'Analisa detail wajib diisi sebelum approve.'); return; }
    const alasan = `[${approveModal.kategori}] ${analisa}`;
    setActionBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { id: approveModal.row.id, statusRekonsiliasi: 'APPROVED', alasanSelisih: alasan });
      pushToast('success', `Opname #${approveModal.row.id} disetujui.`);
      setApproveModal(null);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setActionBusy(false); }
  }

  async function submitCancel() {
    if (!cancelModal) return;
    setActionBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { id: cancelModal.row.id, statusRekonsiliasi: 'CANCELLED', alasanSelisih: cancelModal.reason.trim() || undefined });
      pushToast('success', `Opname #${cancelModal.row.id} dibatalkan.`);
      setCancelModal(null);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setActionBusy(false); }
  }

  function openImport(mode: 'perintah' | 'hasil') {
    setImportMode(mode);
    setImportOpen(true);
  }

  function exportRows(kind: 'csv' | 'xlsx') {
    const headers = ['Periode', 'Tanggal SO', 'Kode Barang', 'Nama Barang', 'Stok Sistem', 'Stok Fisik', 'Selisih', 'Status', 'Alasan', 'PIC'];
    const data = rows.map((r) => [r.periode, r.tanggalSo, r.kodeBarang, r.namaBarang || '', r.stokSistem, r.stokFisik, r.selisih, r.statusRekonsiliasi, r.alasanSelisih || '', r.pic || '']);
    const filename = `opname_${entity.toLowerCase()}_${allDates ? 'semua' : periode || 'periode'}`;
    if (kind === 'csv') downloadCsv(`${filename}.csv`, headers, data);
    else downloadXlsx(`${filename}.xlsx`, 'Stock Opname', headers, data);
    pushToast('success', `Export ${kind === 'csv' ? 'CSV' : 'Excel'} berhasil diunduh.`);
  }

  const statusTabs: Array<{ value: string; label: string; count?: number }> = view === 'riwayat'
    ? [{ value: 'APPROVED', label: 'Approved', count: counts?.APPROVED ?? 0 }, { value: 'CANCELLED', label: 'Cancelled', count: counts?.CANCELLED ?? 0 }]
    : [{ value: 'OPEN', label: 'Open', count: counts?.OPEN ?? 0 }, { value: 'PENDING', label: 'Pending' }];

  const activeChips = [entityLabel, allDates ? 'Semua Periode' : periode || 'Semua Periode', statusFilter ? `Status: ${statusFilter}` : 'Status: Semua', query ? `Cari: ${query}` : null].filter((c): c is string => Boolean(c));

  return (
    <section style={{ marginTop: 14 }}>
      <style>{`
        @media print {
          .no-print, .opname-nav, .opname-actions { display: none !important; }
          .wms-shell-sidebar, .wms-shell-topbar { display: none !important; }
          .wms-shell-main { margin-left: 0 !important; }
          .wms-shell-content { padding: 0 !important; }
          body { background: var(--surface) !important; }
        }
      `}</style>

      <div className="opname-nav" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        {view !== 'menu' && <button type="button" style={buttonGhost} onClick={() => setView('menu')}>← Kembali</button>}
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)' }}>Stock Opname{view !== 'menu' ? ` / ${VIEW_TITLE[view]}` : ''}</div>
        <span style={{ fontSize: 10, fontWeight: 800, color, background: 'var(--surface)7ed', border: '1px solid var(--brand-border)', borderRadius: 999, padding: '2px 8px' }}>{entityLabel}</span>
      </div>

      {view === 'menu' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
          {MENU.map((m) => (
            <button key={m.key} type="button" onClick={() => openView(m.key)} style={{ ...panel, textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 8, border: '1px solid rgba(226,232,240,0.9)' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 38, height: 38, borderRadius: 10, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', color }}><OpnameIcon name={m.icon} /></span>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{m.label}</div>
              <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{m.desc}</div>
            </button>
          ))}
        </div>
      )}

      {view !== 'menu' && (
        <div style={panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{VIEW_TITLE[view]}</div>
            <div className="opname-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {!viewer && view === 'perintah' && (
                <>
                  <button type="button" style={buttonGhost} onClick={() => openImport('perintah')} disabled={busy}>Import Perintah SO</button>
                  <button type="button" style={buttonPrimary(color)} onClick={() => { setForm((p) => ({ ...p, periode: periode || p.periode })); setOpenCreate(true); }} disabled={busy}>+ Perintah SO</button>
                </>
              )}
              {!viewer && view === 'input' && (
                <button type="button" style={buttonGhost} onClick={() => openImport('hasil')} disabled={busy}>Import Hasil SO</button>
              )}
              {view === 'riwayat' && (
                <>
                  <button type="button" style={buttonGhost} onClick={() => { setDraftPeriod(periode); setDraftStatus(statusFilter); setDraftQuery(query); setFilterOpen(true); }}>Filter</button>
                  <button type="button" style={buttonGhost} onClick={() => exportRows('csv')} disabled={rows.length === 0}>Export CSV</button>
                  <button type="button" style={buttonGhost} onClick={() => exportRows('xlsx')} disabled={rows.length === 0}>Export Excel (.xlsx)</button>
                  <button type="button" style={buttonGhost} onClick={() => window.print()}>Cetak / PDF</button>
                </>
              )}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
            {activeChips.map((c, idx) => <span key={`${c}-${idx}`} style={chipStyle}>{c}</span>)}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 10 }}>
            {statusTabs.map((t) => {
              const active = (statusFilter || '') === t.value;
              return (
                <button key={t.value} type="button" onClick={() => onStatusChange(t.value)} disabled={busy} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '7px 11px', borderRadius: 999, border: `1px solid ${active ? color : 'var(--border-strong)'}`, background: active ? 'var(--surface)7ed' : 'var(--surface)', color: active ? color : 'var(--text-muted)', fontSize: 12, fontWeight: 700, cursor: 'pointer', minHeight: 34 }}>
                  {t.label}
                  {t.count !== undefined && (
                    <span style={{ minWidth: 20, textAlign: 'center', padding: '1px 7px', borderRadius: 999, fontSize: 10, fontWeight: 800, background: active ? color : 'var(--border-subtle)', color: active ? 'var(--surface)' : 'var(--text-muted)' }}>{fmtNum(t.count)}</span>
                  )}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10, fontSize: 11 }}>
            <span style={chipStyle}>Open: {fmtNum(kpi?.openCount ?? 0)}</span>
            <span style={chipStyle}>Approved: {fmtNum(kpi?.approvedCount ?? 0)}</span>
            <span style={chipStyle}>Selisih Approved: {fmtNum(kpi?.totalSelisihApproved ?? 0)}</span>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={tableStyle}>
              <thead><tr><th style={th}>Periode</th><th style={th}>Tanggal</th><th style={th}>Kode</th><th style={th}>Nama</th><th style={{ ...th, textAlign: 'right' }}>Sistem</th><th style={{ ...th, textAlign: 'right' }}>Fisik</th><th style={{ ...th, textAlign: 'right' }}>Selisih</th><th style={th}>Status</th>{view !== 'riwayat' && <th style={th}>Aksi</th>}</tr></thead>
              <tbody>
                {rows.length === 0 ? <tr><td style={td} colSpan={view === 'riwayat' ? 8 : 9}><span style={{ color: 'var(--text-subtle)' }}>Belum ada data opname.</span></td></tr> : rows.map((r) => {
                  const statusUpper = String(r.statusRekonsiliasi || '').toUpperCase();
                  const editable = statusUpper === 'OPEN' || statusUpper === 'PENDING';
                  return (
                    <tr key={r.id}>
                      <td style={td}>{r.periode}</td><td style={td}>{r.tanggalSo}</td><td style={td}>{r.kodeBarang}</td><td style={{ ...td, whiteSpace: 'normal' }}>{r.namaBarang || '-'}</td>
                      <td style={numTd}>{fmtNum(r.stokSistem)}</td><td style={numTd}>{fmtNum(r.stokFisik)}</td>
                      <td style={{ ...numTd, fontWeight: 700, color: r.selisih < 0 ? 'var(--danger)' : r.selisih > 0 ? 'var(--success)' : 'var(--text-main)' }}>{fmtNum(r.selisih)}</td>
                      <td style={td}><StatusPill status={r.statusRekonsiliasi} /></td>
                      {view !== 'riwayat' && (
                        <td style={td}>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            {editable && !viewer && (view === 'input' || view === 'approval') && (
                              <button type="button" style={smallBtn(color)} onClick={() => setEditModal({ row: r, stokFisik: String(r.stokFisik), alasanSelisih: r.alasanSelisih || '' })} disabled={busy}>Input Fisik</button>
                            )}
                            {editable && manager && view === 'approval' && (
                              <>
                                <button type="button" style={buttonGhost} onClick={() => void submitResync(r)} disabled={busy || actionBusy}>Re-sync</button>
                                <button type="button" style={smallBtn(color)} onClick={() => { const parsed = parseCause(r.alasanSelisih); setApproveModal({ row: r, kategori: parsed.kategori, analisa: parsed.analisa }); }} disabled={busy}>Approve</button>
                                <button type="button" style={{ ...smallBtn('var(--danger)'), color: 'var(--danger)' }} onClick={() => setCancelModal({ row: r, reason: '' })} disabled={busy}>Batal</button>
                              </>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <TablePagination total={pagination?.totalRows ?? rows.length} page={pagination?.page ?? 1} pageSize={pagination?.pageSize ?? 10} onPageChange={onPageChange} />
        </div>
      )}

      <DialogModal open={openCreate} title="Perintah Stock Opname" description="Stok sistem dihitung otomatis dari mutasi pada tanggal SO." onClose={() => { if (!busy) setOpenCreate(false); }} confirmLabel="Simpan" cancelLabel="Batal" onConfirm={() => { const el = document.getElementById('opname-form') as HTMLFormElement | null; el?.requestSubmit(); }} busy={busy}>
        <form id="opname-form" onSubmit={submitOpname} style={formGrid}>
          <Field label="Periode (YYYY-MM)"><input style={inputStyle} value={form.periode} onChange={(e) => setForm({ ...form, periode: e.target.value })} required /></Field>
          <Field label="Tanggal SO"><input style={inputStyle} type="date" value={form.tanggalSo} onChange={(e) => setForm({ ...form, tanggalSo: e.target.value })} /></Field>
          <Field label="Kode Barang">
            <SearchableSelect value={form.kodeBarang} onChange={(v) => setForm({ ...form, kodeBarang: v })} options={skuOptions} placeholder="Cari kode / nama barang..." allowManual={false} emptyText="Produk tidak ditemukan" />
          </Field>
          <Field label="Stok Fisik"><input style={inputStyle} type="number" step="any" value={form.stokFisik} onChange={(e) => setForm({ ...form, stokFisik: e.target.value })} required /></Field>
          <Field label="Catatan (opsional)"><input style={inputStyle} value={form.alasanSelisih} onChange={(e) => setForm({ ...form, alasanSelisih: e.target.value })} /></Field>
        </form>
      </DialogModal>

      <DialogModal open={!!editModal} title="Input Hasil SO" description={editModal ? `#${editModal.row.id} · ${editModal.row.kodeBarang} · sistem ${fmtNum(editModal.row.stokSistem)}` : undefined} onClose={() => !actionBusy && setEditModal(null)} onConfirm={() => void submitEdit()} confirmLabel={actionBusy ? 'Menyimpan...' : 'Simpan'} cancelLabel="Batal" busy={actionBusy} maxWidth={560}>
        {editModal && (
          <div style={formGrid}>
            <Field label="Stok Fisik"><input style={inputStyle} type="number" step="any" value={editModal.stokFisik} onChange={(e) => setEditModal({ ...editModal, stokFisik: e.target.value })} /></Field>
            <Field label="Catatan"><input style={inputStyle} value={editModal.alasanSelisih} onChange={(e) => setEditModal({ ...editModal, alasanSelisih: e.target.value })} /></Field>
          </div>
        )}
      </DialogModal>

      <DialogModal open={!!approveModal} title="Approve Rekonsiliasi" description={approveModal ? `#${approveModal.row.id} · ${approveModal.row.kodeBarang}` : undefined} onClose={() => !actionBusy && setApproveModal(null)} onConfirm={() => void submitApprove()} confirmLabel={actionBusy ? 'Memproses...' : 'Approve'} cancelLabel="Batal" busy={actionBusy} confirmDisabled={!approveModal?.kategori || !approveModal?.analisa.trim()} maxWidth={560}>
        {approveModal && (
          <div style={{ display: 'grid', gap: 12 }}>
            <label className="wms-field-label">
              Kategori Penyebab Selisih <span style={{ color: 'var(--danger)' }}>*</span>
              <select className="wms-input" style={{ minHeight: 38 }} value={approveModal.kategori} onChange={(e) => setApproveModal({ ...approveModal, kategori: e.target.value })} required>
                <option value="">— Pilih kategori penyebab —</option>
                {CAUSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="wms-field-label">
              Analisa Detail (Wajib) <span style={{ color: 'var(--danger)' }}>*</span>
              <textarea className="wms-input" style={{ minHeight: 90, resize: 'vertical' }} value={approveModal.analisa} onChange={(e) => setApproveModal({ ...approveModal, analisa: e.target.value })} placeholder="Jelaskan penyebab selisih dan tindak lanjutnya..." required />
            </label>
            <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
              Tersimpan sebagai: [Kategori] Analisa detail (kompatibel dengan export CSV/Excel).
            </div>
          </div>
        )}
      </DialogModal>

      <DialogModal open={!!cancelModal} title="Batalkan SO" description={cancelModal ? `Batalkan opname #${cancelModal.row.id}?` : undefined} onClose={() => !actionBusy && setCancelModal(null)} onConfirm={() => void submitCancel()} confirmLabel={actionBusy ? 'Memproses...' : 'Batalkan'} cancelLabel="Batal" busy={actionBusy} danger maxWidth={520}>
        {cancelModal && (
          <label className="wms-field-label">
            Alasan pembatalan (opsional)
            <textarea className="wms-input" rows={3} value={cancelModal.reason} onChange={(e) => setCancelModal({ ...cancelModal, reason: e.target.value })} />
          </label>
        )}
      </DialogModal>

      <DialogModal open={filterOpen} title="Filter Riwayat SO" onClose={() => setFilterOpen(false)} onConfirm={() => { onPeriodeChange(draftPeriod); onStatusChange(draftStatus); onQueryChange(draftQuery); setFilterOpen(false); }} confirmLabel="Terapkan" cancelLabel="Batal" maxWidth={680}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={filterLabel}>Periode<input style={{ ...inputStyle, width: 140 }} value={draftPeriod} onChange={(e) => setDraftPeriod(e.target.value)} placeholder="YYYY-MM" /></label>
          <button type="button" style={buttonGhost} onClick={onAllDates}>Semua Periode</button>
          <label style={filterLabel}>Status
            <select style={{ ...inputStyle, width: 150 }} value={draftStatus} onChange={(e) => setDraftStatus(e.target.value)}>
              <option value="">Semua</option>
              {['OPEN', 'PENDING', 'APPROVED', 'CANCELLED'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label style={{ ...filterLabel, flex: 1, minWidth: 180 }}>Pencarian<input style={inputStyle} value={draftQuery} onChange={(e) => setDraftQuery(e.target.value)} placeholder="Kode / nama / PIC..." /></label>
        </div>
      </DialogModal>

      <ImportModal
        open={importOpen}
        title={importMode === 'perintah' ? 'Import Perintah SO' : 'Import Hasil SO'}
        description="Upload CSV/XLSX. Stok sistem dihitung per tanggal SO; hasil disimpan sebagai PENDING."
        templateName="template_import_opname"
        templateHeaders={['periode', 'tanggal_so', 'kode_barang', 'stok_fisik', 'catatan']}
        templateRows={[[thisMonthWita(), todayWitaIso(), 'SKU-001', 10, 'Contoh']]}
        onClose={() => setImportOpen(false)}
        onImport={onImport}
      />
    </section>
  );
}

const filterLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 };
const numTd: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const chipStyle: React.CSSProperties = { display: 'inline-block', padding: '3px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)' };
