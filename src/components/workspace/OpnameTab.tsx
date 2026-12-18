'use client';

import { useMemo, useState } from 'react';
import TablePagination from '@/components/ui/TablePagination';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import type { OpnameCounts, OpnameItem, OpnameKpi, OpnamePagination, StockItem, WarehouseEntity, WorkspaceUser } from './types';
import type { TabularRow } from '@/lib/import-export';
import ImportModal from './ImportModal';
import { Field, StatusPill, buttonGhost, buttonPrimary, formGrid, inputStyle, kpiGrid, panel, smallBtn, tableStyle, td, th, thisMonthWita, todayWitaIso } from './shared';

type OpnameForm = { periode: string; tanggalSo: string; kodeBarang: string; stokSistem: string; stokFisik: string; alasanSelisih: string };
type ApproveModalState = { row: OpnameItem; alasanSelisih: string };
type CancelModalState = { row: OpnameItem; reason: string };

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
  const manager = ['SPV', 'SUPERVISOR', 'HOD'].includes(String(user?.role || '').toUpperCase());
  const [openCreate, setOpenCreate] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [form, setForm] = useState<OpnameForm>({ periode: periode || thisMonthWita(), tanggalSo: todayWitaIso(), kodeBarang: '', stokSistem: '', stokFisik: '', alasanSelisih: '' });
  const [approveModal, setApproveModal] = useState<ApproveModalState | null>(null);
  const [cancelModal, setCancelModal] = useState<CancelModalState | null>(null);
  const apiBase = `/api/warehouse/${entity.toLowerCase()}/opname`;

  const skuOptions = useMemo<SearchableOption[]>(() => {
    return stockOptions.map((s) => ({
      value: s.kodeBarang,
      label: `${s.kodeBarang} — ${s.namaBarang}`,
      subLabel: `Stok Sistem Saat Ini: ${s.saldo} ${s.satuan || 'Pcs'}`,
      keywords: `${s.namaBarang} ${s.kodeBarang}`,
    }));
  }, [stockOptions]);

  const selectedStock = stockOptions.find((s) => s.kodeBarang === form.kodeBarang) || null;

  const statusTabs = [
    { value: '', label: 'Semua', count: counts?.ALL ?? 0 },
    { value: 'OPEN', label: 'Open', count: counts?.OPEN ?? 0 },
    { value: 'APPROVED', label: 'Approved', count: counts?.APPROVED ?? 0 },
    { value: 'CANCELLED', label: 'Cancelled', count: counts?.CANCELLED ?? 0 },
  ];

  async function submitOpname(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await postJson(apiBase, 'POST', { ...form, periode: form.periode || periode, stokSistem: Number(form.stokSistem), stokFisik: Number(form.stokFisik) });
      pushToast('success', 'Stock opname berhasil disimpan (OPEN).');
      setForm({ periode, tanggalSo: todayWitaIso(), kodeBarang: '', stokSistem: '', stokFisik: '', alasanSelisih: '' });
      setOpenCreate(false);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setBusy(false); }
  }

  async function submitApproveOpname() {
    if (!approveModal) return;
    const alasan = approveModal.alasanSelisih.trim();
    if (!alasan) { pushToast('error', 'Alasan/catatan selisih wajib diisi sebelum approve.'); return; }
    setBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { id: approveModal.row.id, statusRekonsiliasi: 'APPROVED', alasanSelisih: alasan });
      pushToast('success', `Opname #${approveModal.row.id} disetujui.`);
      setApproveModal(null);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setBusy(false); }
  }

  async function submitCancelOpname() {
    if (!cancelModal) return;
    setBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { id: cancelModal.row.id, statusRekonsiliasi: 'CANCELLED', alasanSelisih: cancelModal.reason.trim() || undefined });
      pushToast('success', `Opname #${cancelModal.row.id} dibatalkan.`);
      setCancelModal(null);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setBusy(false); }
  }

  return (
    <section style={{ marginTop: 14 }}>
      <div style={{ ...kpiGrid, gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12, marginBottom: 12 }}>
        <KpiCard label="TOTAL OPNAME" value={fmtNum(kpi?.totalOpname ?? 0)} accent={color} sub="Sesuai filter periode" />
        <KpiCard label="MENUNGGU APPROVAL" value={fmtNum(kpi?.openCount ?? 0)} accent="#C2410C" sub="Status OPEN" />
        <KpiCard label="DISETUJUI (APPROVED)" value={fmtNum(kpi?.approvedCount ?? 0)} accent="#047857" sub="Status APPROVED" />
        <KpiCard label="TOTAL SELISIH APPROVED" value={fmtNum(kpi?.totalSelisihApproved ?? 0)} accent="#1D4ED8" sub="Akumulasi selisih qty" />
      </div>

      <div style={panel}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', flex: 1 }}>
            <label style={{ ...filterLabel, flex: 1, minWidth: 220, maxWidth: 340 }}>
              Pencarian
              <input style={inputStyle} placeholder="Cari kode barang, nama barang, PIC..." value={query} onChange={(e) => onQueryChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSearch(); } }} />
            </label>
            <label style={filterLabel}>
              Periode
              <input style={{ ...inputStyle, width: 140 }} value={periode} onChange={(e) => onPeriodeChange(e.target.value)} placeholder="YYYY-MM" />
            </label>
            <button style={buttonGhost} onClick={onSearch} disabled={busy} type="button">Cari</button>
            <button
              style={{ ...buttonGhost, ...(allDates ? { borderColor: color, color, background: '#fff7ed' } : {}) }}
              onClick={onAllDates}
              disabled={busy}
              type="button"
            >
              Semua Periode
            </button>
          </div>
          {!viewer && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button style={buttonGhost} onClick={() => setImportOpen(true)} disabled={busy} type="button">Import Opname</button>
              <button style={buttonPrimary(color)} onClick={() => { setForm((prev) => ({ ...prev, periode: periode || prev.periode })); setOpenCreate(true); }} disabled={busy} type="button">
                + Mulai Opname
              </button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          {statusTabs.map((t) => {
            const active = (statusFilter || '') === t.value;
            return (
              <button
                key={t.value || 'ALL'}
                type="button"
                onClick={() => onStatusChange(t.value)}
                disabled={busy}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '7px 11px', borderRadius: 999, border: `1px solid ${active ? color : '#D7DFE8'}`, background: active ? '#fff7ed' : '#fff', color: active ? color : '#475569', fontSize: 12, fontWeight: 700, cursor: 'pointer', minHeight: 34 }}
              >
                {t.label}
                <span style={{ minWidth: 20, textAlign: 'center', padding: '1px 7px', borderRadius: 999, fontSize: 10, fontWeight: 800, background: active ? color : '#EEF2F7', color: active ? '#fff' : '#475569' }}>{fmtNum(t.count ?? 0)}</span>
              </button>
            );
          })}
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={tableStyle}>
            <thead><tr><th style={th}>Periode</th><th style={th}>Tanggal</th><th style={th}>Kode</th><th style={th}>Nama</th><th style={th}>Sistem</th><th style={th}>Fisik</th><th style={th}>Selisih</th><th style={th}>Status</th><th style={th}>Aksi</th></tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td style={td} colSpan={9}><span style={{ color: '#6b7280' }}>Belum ada data opname.</span></td></tr> :
                rows.map((r) => {
                  const statusUpper = String(r.statusRekonsiliasi || '').toUpperCase();
                  return (
                    <tr key={r.id}>
                      <td style={td}>{r.periode}</td><td style={td}>{r.tanggalSo}</td><td style={td}>{r.kodeBarang}</td><td style={{ ...td, whiteSpace: 'normal' }}>{r.namaBarang || '-'}</td>
                      <td style={td}>{fmtNum(r.stokSistem)}</td><td style={td}>{fmtNum(r.stokFisik)}</td>
                      <td style={{ ...td, fontWeight: 700, color: r.selisih < 0 ? '#B91C1C' : r.selisih > 0 ? '#047857' : '#111827' }}>{fmtNum(r.selisih)}</td>
                      <td style={td}><StatusPill status={r.statusRekonsiliasi} /></td>
                      <td style={td}>
                        {(statusUpper === 'OPEN' || statusUpper === 'PENDING') && manager ? (
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button style={smallBtn(color)} onClick={() => setApproveModal({ row: r, alasanSelisih: r.alasanSelisih || '' })} disabled={busy} type="button">Approve</button>
                            <button style={{ ...smallBtn('#B91C1C'), color: '#B91C1C' }} onClick={() => setCancelModal({ row: r, reason: '' })} disabled={busy} type="button">Batal</button>
                          </div>
                        ) : <span style={{ color: '#6b7280' }}>-</span>}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        <TablePagination total={pagination?.totalRows ?? rows.length} page={pagination?.page ?? 1} pageSize={pagination?.pageSize ?? 10} onPageChange={onPageChange} />
        <p style={{ margin: '10px 0 0', fontSize: 12, color: '#6b7280' }}>Approve/Batal rekonsiliasi (OPEN → APPROVED/CANCELLED) hanya untuk SPV/SUPERVISOR/HOD, dengan alasan selisih untuk approve.</p>
      </div>

      <DialogModal open={openCreate} title="Mulai Stock Opname" description="Input hasil hitung fisik untuk dibandingkan dengan stok sistem." onClose={() => { if (!busy) setOpenCreate(false); }} confirmLabel="Simpan Opname" cancelLabel="Batal" onConfirm={() => { const formEl = document.getElementById('opname-form') as HTMLFormElement | null; formEl?.requestSubmit(); }} busy={busy}>
        <form id="opname-form" onSubmit={submitOpname} style={formGrid}>
          <Field label="Periode (YYYY-MM)"><input style={inputStyle} value={form.periode} onChange={(e) => setForm({ ...form, periode: e.target.value })} placeholder="2026-03" required /></Field>
          <Field label="Tanggal SO"><input style={inputStyle} type="date" value={form.tanggalSo} onChange={(e) => setForm({ ...form, tanggalSo: e.target.value })} /></Field>
          <Field label="Kode Barang">
            <SearchableSelect value={form.kodeBarang} onChange={(v) => setForm((prev) => ({ ...prev, kodeBarang: v }))} onSelectOption={(opt) => { const found = stockOptions.find((s) => s.kodeBarang === opt?.value); setForm((prev) => ({ ...prev, kodeBarang: opt?.value ?? prev.kodeBarang, stokSistem: found ? String(found.saldo) : prev.stokSistem })); }} options={skuOptions} placeholder="Cari kode / nama barang..." required />
          </Field>
          <Field label="Stok Sistem"><input style={inputStyle} type="number" step="any" value={form.stokSistem} onChange={(e) => setForm({ ...form, stokSistem: e.target.value })} required /></Field>
          <Field label="Stok Fisik"><input style={inputStyle} type="number" step="any" value={form.stokFisik} onChange={(e) => setForm({ ...form, stokFisik: e.target.value })} required /></Field>
          <Field label="Alasan Selisih (opsional)"><input style={inputStyle} value={form.alasanSelisih} onChange={(e) => setForm({ ...form, alasanSelisih: e.target.value })} /></Field>
        </form>
        {selectedStock && <p style={{ margin: '10px 0 0', fontSize: 12, color: '#475569' }}>Stok sistem saat ini untuk <strong>{selectedStock.kodeBarang}</strong>: <strong>{selectedStock.saldo} {selectedStock.satuan || 'Pcs'}</strong>{selectedStock.status === 'MENIPIS' ? ' (Menipis)' : selectedStock.status === 'HABIS' ? ' (Habis)' : ''}</p>}
      </DialogModal>

      <DialogModal open={!!approveModal} title="Approve Rekonsiliasi Opname" description={approveModal ? `Opname #${approveModal.row.id} (${approveModal.row.kodeBarang}) akan disetujui (OPEN → APPROVED).` : undefined} confirmLabel="Setujui Opname" onClose={() => !busy && setApproveModal(null)} onConfirm={() => void submitApproveOpname()} busy={busy} confirmDisabled={!approveModal?.alasanSelisih.trim()}>
        {approveModal && (
          <div style={{ display: 'grid', gap: 12 }}>
            <label className="wms-field-label">Alasan / Catatan Selisih <span style={{ color: '#dc2626' }}>*</span>
              <textarea className="wms-input" style={{ minHeight: 90, resize: 'vertical' }} value={approveModal.alasanSelisih} onChange={(e) => setApproveModal({ ...approveModal, alasanSelisih: e.target.value })} placeholder="Contoh: selisih karena barang rusak saat handling / salah hitung / retur supplier" required />
              <span className="wms-field-hint">Wajib diisi sebelum approve.</span>
            </label>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={!!cancelModal}
        title="Batalkan Stock Opname"
        description={cancelModal ? `Batalkan opname #${cancelModal.row.id} (${cancelModal.row.kodeBarang})? Status akan menjadi CANCELLED.` : undefined}
        confirmLabel="Batalkan Opname"
        onClose={() => !busy && setCancelModal(null)}
        onConfirm={() => void submitCancelOpname()}
        busy={busy}
        danger
        maxWidth={520}
      >
        {cancelModal && (
          <label className="wms-field-label">
            Alasan pembatalan (opsional)
            <textarea className="wms-input" rows={3} value={cancelModal.reason} onChange={(e) => setCancelModal({ ...cancelModal, reason: e.target.value })} placeholder="Tuliskan alasan pembatalan..." />
          </label>
        )}
      </DialogModal>

      <ImportModal
        open={importOpen}
        title="Import Stock Opname"
        description="Upload CSV/XLSX hasil hitung fisik. Baris dibuat dengan status PENDING untuk direview."
        templateName="template_import_opname"
        templateHeaders={['periode', 'tanggal_so', 'kode_barang', 'stok_fisik', 'catatan']}
        templateRows={[[thisMonthWita(), todayWitaIso(), 'SKU-001', 10, 'Contoh']]}
        onClose={() => setImportOpen(false)}
        onImport={onImport}
      />
    </section>
  );
}

function KpiCard({ label, value, accent, sub }: { label: string; value: string; accent: string; sub?: string }) {
  return (
    <div style={{ ...panel, padding: '14px 16px', minWidth: 0 }}>
      <div style={{ fontSize: 11, letterSpacing: '0.05em', color: '#64748b', fontWeight: 700 }}>{label}</div>
      <div style={{ marginTop: 6, fontSize: 24, fontWeight: 800, color: accent, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{value}</div>
      {sub ? <div style={{ marginTop: 4, fontSize: 11, color: '#64748b', fontWeight: 600 }}>{sub}</div> : null}
    </div>
  );
}

const filterLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600 };
