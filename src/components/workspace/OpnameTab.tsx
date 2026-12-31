'use client';

import { useMemo, useState } from 'react';
import TablePagination from '@/components/ui/TablePagination';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import type { OpnameCounts, OpnameItem, OpnameKpi, OpnamePagination, StockItem, WarehouseEntity, WorkspaceUser } from './types';
import type { TabularRow } from '@/lib/import-export';
import { downloadCsv, downloadXlsx } from '@/lib/import-export';
import ExportGsheetButton from '@/components/ui/ExportGsheetButton';
import { canCountOpname, canViewOpnameResults } from '@/lib/opname-access';
import ImportModal from './ImportModal';
import { Field, StatusPill, buttonGhost, buttonPrimary, formGrid, inputStyle, panel, smallBtn, tableStyle, td, th, thisMonthWita, todayWitaIso } from './shared';

type OpnameForm = { periode: string; tanggalSo: string; kodeBarang: string; stokFisik: string; alasanSelisih: string };
type View = 'menu' | 'perintah' | 'input' | 'approval' | 'riwayat' | 'discrepancy';
type IconName = 'order' | 'input' | 'approval' | 'history' | 'discrepancy';

const MENU: Array<{ key: View; label: string; desc: string; icon: IconName }> = [
  { key: 'perintah', label: 'Perintah SO', desc: 'Buat jadwal/perintah SO baru (manual atau import).', icon: 'order' },
  { key: 'input', label: 'Input SO', desc: 'Input/ubah stok fisik & catatan lapangan untuk baris OPEN/PENDING.', icon: 'input' },
  { key: 'approval', label: 'Hasil SO & Approval', desc: 'Review selisih, re-sync sistem, approve, atau batalkan.', icon: 'approval' },
  { key: 'discrepancy', label: 'Selisih SO (Discrepancy)', desc: 'Filter baris dengan selisih stok dan isi alasan tindak lanjut.', icon: 'discrepancy' },
  { key: 'riwayat', label: 'Riwayat & Rekap SO', desc: 'Arsip APPROVED/CANCELLED dengan filter dan export.', icon: 'history' },
];

const VIEW_TITLE: Record<Exclude<View, 'menu'>, string> = {
  perintah: 'Perintah SO',
  input: 'Input SO',
  approval: 'Hasil SO & Approval',
  discrepancy: 'Selisih SO (Discrepancy)',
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
    case 'discrepancy':
      return <svg {...common}><path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4" /><path d="M12 17h.01" /></svg>;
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

function fmtNum(n: number | null | undefined) {
  if (n === null || n === undefined) return '-';
  const value = Number(n);
  if (!Number.isFinite(value)) return '-';
  return value.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}

function selisihColor(n: number | null | undefined) {
  if (n === null || n === undefined || !Number.isFinite(n)) return 'var(--text-main)';
  return n < 0 ? 'var(--danger)' : n > 0 ? 'var(--success)' : 'var(--text-main)';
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
  onImport: (rows: TabularRow[], mode: 'perintah' | 'hasil') => Promise<{ success: number; failed: number; errors?: string[] }>;
}) {
  const canCount = canCountOpname(user?.role);
  const canViewResults = canViewOpnameResults(user?.role);
  const visibleMenu = MENU.filter((m) => {
    if (m.key === 'input') return canCount;
    if (m.key === 'perintah' || m.key === 'approval' || m.key === 'discrepancy' || m.key === 'riwayat') return canViewResults;
    return true;
  });
  const entityLabel = entity === 'EPIC' ? 'CV EPIC' : 'PT GEA';
  const apiBase = `/api/warehouse/${entity.toLowerCase()}/opname`;

  const [view, setView] = useState<View>('menu');
  const [openCreate, setOpenCreate] = useState(false);
  const [createTab, setCreateTab] = useState<'single' | 'bulk'>('single');
  const [form, setForm] = useState<OpnameForm>({ periode: periode || thisMonthWita(), tanggalSo: todayWitaIso(), kodeBarang: '', stokFisik: '', alasanSelisih: '' });
  const [bulkForm, setBulkForm] = useState<{ periode: string; tanggalSo: string; catatan: string }>({ periode: periode || thisMonthWita(), tanggalSo: todayWitaIso(), catatan: '' });
  const [bulkQuery, setBulkQuery] = useState('');
  const [bulkSelected, setBulkSelected] = useState<string[]>([]);
  const [approveModal, setApproveModal] = useState<{ row: OpnameItem; kategori: string; analisa: string } | null>(null);
  const [bulkApproveOpen, setBulkApproveOpen] = useState(false);
  const [cancelModal, setCancelModal] = useState<{ row: OpnameItem; reason: string } | null>(null);
  const [editModal, setEditModal] = useState<{ row: OpnameItem; stokFisik: string; alasanSelisih: string } | null>(null);
  const [reasonModal, setReasonModal] = useState<{ row: OpnameItem; alasanSelisih: string } | null>(null);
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

  const filteredBulkSkus = useMemo(() => {
    const q = bulkQuery.trim().toLowerCase();
    if (!q) return stockOptions;
    return stockOptions.filter((s) => (
      String(s.kodeBarang || '').toLowerCase().includes(q)
      || String(s.namaBarang || '').toLowerCase().includes(q)
    ));
  }, [stockOptions, bulkQuery]);

  function openCreateModal() {
    setForm((p) => ({ ...p, periode: periode || p.periode }));
    setBulkForm({ periode: periode || thisMonthWita(), tanggalSo: todayWitaIso(), catatan: '' });
    setBulkQuery('');
    setBulkSelected([]);
    setCreateTab('single');
    setOpenCreate(true);
  }

  function toggleBulkSku(kode: string) {
    setBulkSelected((prev) => (prev.includes(kode) ? prev.filter((k) => k !== kode) : [...prev, kode]));
  }

  function selectAllFilteredSkus() {
    setBulkSelected((prev) => {
      const next = new Set(prev);
      for (const s of filteredBulkSkus) next.add(s.kodeBarang);
      return Array.from(next);
    });
  }

  async function submitBulkOrder() {
    if (!canViewResults) {
      pushToast('error', 'Hanya SPV/SUPERVISOR/HOD yang dapat membuat perintah SO.');
      return;
    }
    if (bulkSelected.length === 0) {
      pushToast('error', 'Pilih minimal 1 SKU untuk membuat perintah SO massal.');
      return;
    }
    const periodeBulk = (bulkForm.periode || periode || '').trim();
    if (!/^\d{4}-\d{2}$/.test(periodeBulk)) {
      pushToast('error', 'Periode harus format YYYY-MM.');
      return;
    }
    setBusy(true);
    try {
      const res = await postJson(apiBase, 'POST', {
        mode: 'bulk_order',
        periode: periodeBulk,
        tanggalSo: bulkForm.tanggalSo || todayWitaIso(),
        kodeBarangs: bulkSelected,
        catatan: bulkForm.catatan,
      });
      const created = Number(res?.created ?? 0);
      const skipped = Number(res?.skipped ?? 0);
      const notFound = Number(res?.notFound ?? 0);
      pushToast(created > 0 ? 'success' : 'info', `Perintah SO massal: ${created} dibuat, ${skipped} dilewati (sudah ada), ${notFound} SKU tidak ditemukan.`);
      setOpenCreate(false);
      setCreateTab('single');
      setBulkSelected([]);
      setBulkQuery('');
      await onReload();
    } catch (err: any) {
      pushToast('error', err.message || 'Gagal membuat perintah SO massal.');
    } finally {
      setBusy(false);
    }
  }

  function openView(next: View) {
    setView(next);
    onPageChange(1);
    if (next === 'riwayat') onStatusChange('APPROVED');
    else if (next === 'discrepancy') onStatusChange('DISCREPANCY');
    else onStatusChange('OPEN');
  }

  async function submitOpname(e: React.FormEvent) {
    e.preventDefault();
    const isOrder = form.stokFisik.trim() === '';
    if (isOrder && !canViewResults) {
      pushToast('error', 'Hanya SPV/SUPERVISOR/HOD yang dapat membuat perintah SO.');
      return;
    }
    let stokFisik: number | undefined;
    if (!isOrder) {
      stokFisik = Number(form.stokFisik);
      if (!Number.isFinite(stokFisik) || stokFisik < 0) {
        pushToast('error', 'Stok fisik harus berupa angka >= 0, atau kosongkan untuk membuat perintah SO.');
        return;
      }
    }
    setBusy(true);
    try {
      const payload = isOrder
        ? { periode: form.periode || periode, tanggalSo: form.tanggalSo, kodeBarang: form.kodeBarang, alasanSelisih: form.alasanSelisih, mode: 'order' }
        : { ...form, periode: form.periode || periode, stokFisik, mode: 'count' };
      await postJson(apiBase, 'POST', payload);
      pushToast('success', isOrder
        ? 'Perintah SO berhasil dibuat (OPEN - Belum Dihitung).'
        : 'Hasil hitung fisik SO berhasil disimpan (PENDING - menunggu review).');
      setForm({ periode, tanggalSo: todayWitaIso(), kodeBarang: '', stokFisik: '', alasanSelisih: '' });
      setOpenCreate(false);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setBusy(false); }
  }

  async function submitEdit() {
    if (!editModal) return;
    const qty = Number(editModal.stokFisik);
    if (editModal.stokFisik.trim() === '' || !Number.isFinite(qty) || qty < 0) {
      pushToast('error', 'Stok fisik harus berupa angka >= 0.');
      return;
    }
    setActionBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { id: editModal.row.id, action: 'EDIT', stokFisik: qty, alasanSelisih: editModal.alasanSelisih });
      pushToast('success', `SO #${editModal.row.id} diperbarui (PENDING - menunggu review).`);
      setEditModal(null);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setActionBusy(false); }
  }

  async function submitReason() {
    if (!reasonModal) return;
    const alasanSelisih = reasonModal.alasanSelisih.trim();
    if (!alasanSelisih) {
      pushToast('error', 'Alasan selisih wajib diisi.');
      return;
    }
    const qty = Number(reasonModal.row.stokFisik);
    if (reasonModal.row.stokFisik === null || !Number.isFinite(qty) || qty < 0) {
      pushToast('error', 'Stok fisik belum dihitung.');
      return;
    }
    setActionBusy(true);
    try {
      await postJson(apiBase, 'PATCH', {
        id: reasonModal.row.id,
        action: 'EDIT',
        stokFisik: qty,
        alasanSelisih,
      });
      pushToast('success', `Alasan selisih SO #${reasonModal.row.id} disimpan.`);
      setReasonModal(null);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Gagal menyimpan alasan selisih.'); }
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
      await postJson(apiBase, 'PATCH', { id: approveModal.row.id, statusRekonsiliasi: 'APPROVED', alasanSelisih: alasan, resync: true });
      pushToast('success', `Opname #${approveModal.row.id} disetujui.`);
      setApproveModal(null);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setActionBusy(false); }
  }

  async function submitBulkApproveNoDiscrepancy() {
    if (!canViewResults) return;
    setActionBusy(true);
    try {
      const res = await postJson(apiBase, 'PATCH', {
        action: 'BULK_APPROVE_NO_DISCREPANCY',
        filters: { periode, allDates, status: statusFilter, q: query },
      });
      const approved = Number(res?.approved ?? 0);
      const skipped = Number(res?.skipped ?? 0);
      const failed = Number(res?.failed ?? 0);
      const total = Number(res?.total ?? 0);
      pushToast(
        failed > 0 ? 'warning' : approved > 0 ? 'success' : 'info',
        `Approve massal tanpa selisih: ${approved} disetujui, ${skipped} dilewati, ${failed} gagal dari ${total} baris.`
      );
      setBulkApproveOpen(false);
      await onReload();
    } catch (err: any) {
      pushToast('error', err.message || 'Gagal approve massal tanpa selisih.');
    } finally {
      setActionBusy(false);
    }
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

  async function submitCancelApprove(row: OpnameItem) {
    if (!canViewResults) return;
    const ok = window.confirm(`Batalkan status APPROVED untuk SKU ${row.kodeBarang} dan kembalikan ke PENDING?`);
    if (!ok) return;
    setActionBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { id: row.id, action: 'CANCEL_APPROVE' });
      pushToast('success', `Approval opname #${row.id} dibatalkan (kembali ke PENDING).`);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Gagal membatalkan approve.'); }
    finally { setActionBusy(false); }
  }

  function openImport(mode: 'perintah' | 'hasil') {
    setImportMode(mode);
    setImportOpen(true);
  }

  function exportRows(kind: 'csv' | 'xlsx') {
    if (!canViewResults) {
      pushToast('error', 'Hanya SPV/SUPERVISOR/HOD yang dapat mengekspor hasil stock opname.');
      return;
    }
    const headers = ['Periode', 'Tanggal SO', 'Kode Barang', 'Nama Barang', 'Stok Sistem', 'Stok Fisik', 'Selisih', 'Status', 'Alasan', 'PIC'];
    const data = rows.map((r) => [r.periode, r.tanggalSo, r.kodeBarang, r.namaBarang || '', r.stokSistem ?? '', r.stokFisik ?? '', r.selisih ?? '', r.statusRekonsiliasi, r.alasanSelisih || '', r.pic || '']);
    const filename = `opname_${entity.toLowerCase()}_${allDates ? 'semua' : periode || 'periode'}`;
    if (kind === 'csv') downloadCsv(`${filename}.csv`, headers, data);
    else downloadXlsx(`${filename}.xlsx`, 'Stock Opname', headers, data);
    pushToast('success', `Export ${kind === 'csv' ? 'CSV' : 'Excel'} berhasil diunduh.`);
  }

  const fullStatusTabs: Array<{ value: string; label: string; count?: number }> = [
    { value: '', label: 'Semua', count: counts?.ALL ?? 0 },
    { value: 'OPEN', label: 'Open', count: counts?.OPEN ?? 0 },
    { value: 'PENDING', label: 'Pending', count: counts?.PENDING ?? 0 },
    { value: 'DISCREPANCY', label: 'Discrepancy', count: counts?.DISCREPANCY ?? 0 },
    { value: 'APPROVED', label: 'Approved', count: counts?.APPROVED ?? 0 },
    { value: 'CANCELLED', label: 'Cancelled', count: counts?.CANCELLED ?? 0 },
  ];
  const statusTabs: Array<{ value: string; label: string; count?: number }> = view === 'riwayat'
    ? [
        { value: 'APPROVED', label: 'Approved', count: counts?.APPROVED ?? 0 },
        { value: 'REJECTED', label: 'Rejected', count: counts?.REJECTED ?? 0 },
        { value: 'CANCELLED', label: 'Cancelled', count: counts?.CANCELLED ?? 0 },
      ]
    : view === 'discrepancy' || view === 'approval'
      ? fullStatusTabs
      : [
          { value: 'OPEN', label: 'Open', count: counts?.OPEN ?? 0 },
          { value: 'PENDING', label: 'Pending', count: counts?.PENDING ?? 0 },
          { value: 'DISCREPANCY', label: 'Discrepancy', count: counts?.DISCREPANCY ?? 0 },
        ];

  const activeChips = [entityLabel, allDates ? 'Semua Periode' : periode || 'Semua Periode', statusFilter ? `Status: ${statusFilter}` : 'Status: Semua', query ? `Cari: ${query}` : null].filter((c): c is string => Boolean(c));
  const showActionCol = view !== 'riwayat' || (view === 'riwayat' && canViewResults);
  // Periode, Tanggal, Kode, Nama, (Sistem), Fisik, (Selisih), Status, PIC Hitung, PIC Discrep, PIC Approve, (Alasan), (Aksi)
  const tableColSpan = 8 + (canViewResults ? 3 : 0) + (showActionCol ? 1 : 0);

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
        visibleMenu.length === 0 ? (
          <div style={{ ...panel, textAlign: 'center', color: 'var(--text-subtle)', fontSize: 12, padding: '26px 14px' }}>
            Role Anda tidak memiliki akses input hitung fisik maupun hasil stock opname.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
            {visibleMenu.map((m) => (
              <button key={m.key} type="button" onClick={() => openView(m.key)} style={{ ...panel, textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 8, border: '1px solid rgba(226,232,240,0.9)' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 38, height: 38, borderRadius: 10, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', color }}><OpnameIcon name={m.icon} /></span>
                  {m.key === 'discrepancy' && canViewResults && (
                    <span aria-label={`${counts?.DISCREPANCY ?? 0} baris discrepancy`} style={{ minWidth: 24, textAlign: 'center', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 800, background: (counts?.DISCREPANCY ?? 0) > 0 ? 'var(--danger)' : 'var(--border-subtle)', color: (counts?.DISCREPANCY ?? 0) > 0 ? 'var(--surface)' : 'var(--text-muted)' }}>{fmtNum(counts?.DISCREPANCY ?? 0)}</span>
                  )}
                </div>
                <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{m.label}</div>
                <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{m.desc}</div>
              </button>
            ))}
          </div>
        )
      )}

      {view !== 'menu' && (
        <div style={panel}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{VIEW_TITLE[view]}</div>
            <div className="opname-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {canViewResults && view === 'perintah' && (
                <>
                  <button type="button" style={buttonGhost} onClick={() => openImport('perintah')} disabled={busy}>Import Perintah SO</button>
                  <button type="button" style={buttonPrimary(color)} onClick={openCreateModal} disabled={busy}>+ Perintah SO</button>
                </>
              )}
              {canCount && view === 'input' && (
                <button type="button" style={buttonGhost} onClick={() => openImport('hasil')} disabled={busy}>Import Hasil SO</button>
              )}
              {canViewResults && view === 'approval' && (
                <button
                  type="button"
                  style={buttonPrimary(color)}
                  onClick={() => setBulkApproveOpen(true)}
                  disabled={busy || actionBusy || (statusFilter !== '' && statusFilter !== 'PENDING')}
                  title={statusFilter !== '' && statusFilter !== 'PENDING' ? 'Hanya tersedia saat filter status Semua atau Pending.' : undefined}
                >
                  Approve Semua (Tanpa Selisih)
                </button>
              )}
              {canViewResults && view === 'riwayat' && (
                <>
                  <button type="button" style={buttonGhost} onClick={() => { setDraftPeriod(periode); setDraftStatus(statusFilter); setDraftQuery(query); setFilterOpen(true); }}>Filter</button>
                  <button type="button" style={buttonGhost} onClick={() => exportRows('csv')} disabled={rows.length === 0}>Export CSV</button>
                  <button type="button" style={buttonGhost} onClick={() => exportRows('xlsx')} disabled={rows.length === 0}>Export Excel (.xlsx)</button>
                  <ExportGsheetButton
                    entity={entity}
                    report="opname_history"
                    filters={{ periode, allDates, status: statusFilter, q: query }}
                    disabled={rows.length === 0}
                    style={buttonGhost}
                    onToast={pushToast}
                  />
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
            <span style={chipStyle}>Open: {fmtNum(counts?.OPEN ?? kpi?.openCount ?? 0)}</span>
            <span style={chipStyle}>Pending: {fmtNum(counts?.PENDING ?? kpi?.pendingCount ?? 0)}</span>
            <span style={chipStyle}>Discrepancy: {fmtNum(counts?.DISCREPANCY ?? kpi?.discrepCount ?? 0)}</span>
            <span style={chipStyle}>Approved: {fmtNum(counts?.APPROVED ?? kpi?.approvedCount ?? 0)}</span>
            {canViewResults && <span style={chipStyle}>Selisih Approved: {fmtNum(kpi?.totalSelisihApproved ?? 0)}</span>}
          </div>

          {view === 'discrepancy' ? (
            rows.length === 0 ? (
              <div style={{ border: '1px dashed var(--border-subtle)', borderRadius: 12, padding: '26px 14px', textAlign: 'center', color: 'var(--text-subtle)', fontSize: 12, background: 'var(--surface-muted)' }}>Tidak ada baris discrepancy untuk filter ini.</div>
            ) : (
              <div style={{ display: 'grid', gap: 10 }}>
                {rows.map((r) => {
                  const statusUpper = String(r.statusRekonsiliasi || '').toUpperCase();
                  const editable = statusUpper === 'OPEN' || statusUpper === 'PENDING' || statusUpper === 'DISCREPANCY';
                  return (
                    <div key={r.id} style={{ border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 12, display: 'grid', gap: 10, background: 'var(--surface)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{r.kodeBarang} — {r.namaBarang || '-'}</div>
                          <div style={{ marginTop: 2, fontSize: 11, color: 'var(--text-subtle)' }}>{r.periode} · {r.tanggalSo}</div>
                          <div style={{ marginTop: 4, fontSize: 11, color: 'var(--text-subtle)', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                            <span>PIC Hitung: <b style={{ color: 'var(--text-main)' }}>{r.pic || '-'}</b></span>
                            <span>PIC Discrep: <b style={{ color: r.picDiscrep ? '#B91C1C' : 'var(--text-subtle)' }}>{r.picDiscrep || '-'}</b></span>
                            <span>PIC Approve: <b style={{ color: r.picApprove ? 'var(--success)' : 'var(--text-subtle)' }}>{r.picApprove || '-'}</b></span>
                          </div>
                        </div>
                        <StatusPill status={r.statusRekonsiliasi} />
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 8 }}>
                        <div style={metricBox}>
                          <div style={metricLabel}>STOK SISTEM</div>
                          <div style={metricValue}>{fmtNum(r.stokSistem)}</div>
                        </div>
                        <div style={metricBox}>
                          <div style={metricLabel}>STOK FISIK</div>
                          <div style={metricValue}>{fmtNum(r.stokFisik)}</div>
                        </div>
                        <div style={metricBox}>
                          <div style={metricLabel}>SELISIH</div>
                          <div style={{ ...metricValue, color: selisihColor(r.selisih) }}>{fmtNum(r.selisih)}</div>
                        </div>
                      </div>
                      <div style={{ padding: '9px 11px', borderRadius: 10, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)' }}>
                        <div style={metricLabel}>ALASAN SELISIH</div>
                        <div style={{ marginTop: 3, fontSize: 12, color: r.alasanSelisih ? 'var(--text-main)' : 'var(--text-subtle)', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{r.alasanSelisih || 'Belum diisi'}</div>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        {editable && canViewResults && canCount ? (
                          <button type="button" style={smallBtn(color)} onClick={() => setReasonModal({ row: r, alasanSelisih: r.alasanSelisih || '' })} disabled={busy || actionBusy}>
                            {r.alasanSelisih ? 'Ubah Alasan Selisih' : 'Isi Alasan Selisih'}
                          </button>
                        ) : statusUpper !== 'APPROVED' ? (
                          <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{!canCount ? 'Hanya lihat' : `Status ${statusUpper} terkunci`}</span>
                        ) : null}
                        {canViewResults && statusUpper === 'APPROVED' && (
                          <button type="button" style={buttonGhost} onClick={() => void submitCancelApprove(r)} disabled={busy || actionBusy}>Batal Approve</button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={tableStyle}>
                <thead><tr>
                  <th style={th}>Periode</th><th style={th}>Tanggal</th><th style={th}>Kode</th><th style={th}>Nama</th>
                  {canViewResults && <th style={{ ...th, textAlign: 'right' }}>Sistem</th>}
                  <th style={{ ...th, textAlign: 'right' }}>Fisik</th>
                  {canViewResults && <th style={{ ...th, textAlign: 'right' }}>Selisih</th>}
                  <th style={th}>Status</th>
                  <th style={th}>PIC Hitung</th>
                  <th style={th}>PIC Discrep</th>
                  <th style={th}>PIC Approve</th>
                  {canViewResults && <th style={th}>Alasan Selisih</th>}
                  {showActionCol && <th style={th}>Aksi</th>}
                </tr></thead>
                <tbody>
                  {rows.length === 0 ? <tr><td style={td} colSpan={tableColSpan}><span style={{ color: 'var(--text-subtle)' }}>Belum ada data opname.</span></td></tr> : rows.map((r) => {
                    const statusUpper = String(r.statusRekonsiliasi || '').toUpperCase();
                    const counted = r.isCounted ?? statusUpper !== 'OPEN';
                    const editable = statusUpper === 'OPEN' || statusUpper === 'PENDING' || statusUpper === 'DISCREPANCY';
                    const reviewable = statusUpper === 'OPEN' || statusUpper === 'PENDING';
                    return (
                      <tr key={r.id}>
                        <td style={td}>{r.periode}</td><td style={td}>{r.tanggalSo}</td><td style={td}>{r.kodeBarang}</td><td style={{ ...td, whiteSpace: 'normal' }}>{r.namaBarang || '-'}</td>
                        {canViewResults && <td style={numTd}>{fmtNum(r.stokSistem)}</td>}
                        <td style={numTd}>{counted ? fmtNum(r.stokFisik) : 'Belum dihitung'}</td>
                        {canViewResults && <td style={{ ...numTd, fontWeight: 700, color: selisihColor(r.selisih) }}>{fmtNum(r.selisih)}</td>}
                        <td style={td}><StatusPill status={r.statusRekonsiliasi} /></td>
                        <td style={td}>{r.pic || '-'}</td>
                        <td style={{ ...td, color: r.picDiscrep ? '#B91C1C' : 'var(--text-subtle)', fontWeight: r.picDiscrep ? 700 : 400 }}>{r.picDiscrep || '-'}</td>
                        <td style={{ ...td, color: r.picApprove ? 'var(--success)' : 'var(--text-subtle)', fontWeight: r.picApprove ? 700 : 400 }}>{r.picApprove || '-'}</td>
                        {canViewResults && <td style={{ ...td, whiteSpace: 'normal', minWidth: 180 }}>{r.alasanSelisih || '-'}</td>}
                        {showActionCol && (
                          <td style={td}>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              {editable && canCount && (view === 'input' || (view === 'approval' && canViewResults)) && (
                                <button type="button" style={smallBtn(color)} onClick={() => setEditModal({ row: r, stokFisik: counted ? (r.stokFisik === null ? '' : String(r.stokFisik)) : '', alasanSelisih: r.alasanSelisih || '' })} disabled={busy}>Input Fisik</button>
                              )}
                              {reviewable && canViewResults && view === 'approval' && (
                                <>
                                  <button type="button" style={buttonGhost} onClick={() => void submitResync(r)} disabled={busy || actionBusy}>Re-sync</button>
                                  <button type="button" style={smallBtn(color)} onClick={() => { const parsed = parseCause(r.alasanSelisih); setApproveModal({ row: r, kategori: parsed.kategori, analisa: parsed.analisa }); }} disabled={busy}>Approve</button>
                                  <button type="button" style={{ ...smallBtn('var(--danger)'), color: 'var(--danger)' }} onClick={() => setCancelModal({ row: r, reason: '' })} disabled={busy}>Batal</button>
                                </>
                              )}
                              {canViewResults && statusUpper === 'APPROVED' && (view === 'riwayat' || (view as View) === 'discrepancy') && (
                                <button type="button" style={buttonGhost} onClick={() => void submitCancelApprove(r)} disabled={busy || actionBusy}>Batal Approve</button>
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
          )}
          <TablePagination total={pagination?.totalRows ?? rows.length} page={pagination?.page ?? 1} pageSize={pagination?.pageSize ?? 10} onPageChange={onPageChange} />
        </div>
      )}

      <DialogModal
        open={openCreate}
        title="Perintah Stock Opname"
        description={createTab === 'single'
          ? 'Stok sistem dihitung otomatis dari mutasi pada tanggal SO.'
          : 'Buat perintah SO untuk banyak SKU sekaligus. Baris baru berstatus OPEN (Belum Dihitung).'}
        onClose={() => { if (!busy) setOpenCreate(false); }}
        confirmLabel={createTab === 'single' ? 'Simpan' : 'Buat Perintah SO Massal'}
        cancelLabel="Batal"
        onConfirm={() => {
          if (createTab === 'single') {
            const el = document.getElementById('opname-form') as HTMLFormElement | null;
            el?.requestSubmit();
          } else {
            void submitBulkOrder();
          }
        }}
        confirmDisabled={createTab === 'bulk' && bulkSelected.length === 0}
        busy={busy}
        maxWidth={createTab === 'bulk' ? 720 : undefined}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <div role="tablist" aria-label="Mode Perintah SO" style={{ display: 'flex', gap: 6, padding: 4, borderRadius: 10, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)' }}>
            {([
              { key: 'single' as const, label: 'Satuan' },
              { key: 'bulk' as const, label: 'Massal (Pilih SKU)' },
            ]).map((t) => {
              const active = createTab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setCreateTab(t.key)}
                  disabled={busy}
                  style={{
                    flex: 1,
                    minHeight: 36,
                    padding: '7px 12px',
                    borderRadius: 8,
                    border: active ? `1px solid ${color}` : '1px solid transparent',
                    background: active ? 'var(--surface)' : 'transparent',
                    color: active ? color : 'var(--text-muted)',
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {t.label}
                </button>
              );
            })}
          </div>

          {createTab === 'single' ? (
            <form id="opname-form" onSubmit={submitOpname} style={formGrid}>
              <Field label="Periode (YYYY-MM)"><input style={inputStyle} value={form.periode} onChange={(e) => setForm({ ...form, periode: e.target.value })} required /></Field>
              <Field label="Tanggal SO"><input style={inputStyle} type="date" value={form.tanggalSo} onChange={(e) => setForm({ ...form, tanggalSo: e.target.value })} /></Field>
              <Field label="Kode Barang">
                <SearchableSelect value={form.kodeBarang} onChange={(v) => setForm({ ...form, kodeBarang: v })} options={skuOptions} placeholder="Cari kode / nama barang..." allowManual={false} emptyText="Produk tidak ditemukan" />
              </Field>
              <Field label="Stok Fisik (Opsional)">
                <input style={inputStyle} type="number" min={0} step="any" value={form.stokFisik} onChange={(e) => setForm({ ...form, stokFisik: e.target.value })} placeholder="Kosongkan untuk Perintah SO" />
                <span style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 500 }}>Opsional — kosongkan untuk membuat Perintah SO (Belum Dihitung) yang akan dihitung via Mobile</span>
              </Field>
              <Field label="Catatan (opsional)"><input style={inputStyle} value={form.alasanSelisih} onChange={(e) => setForm({ ...form, alasanSelisih: e.target.value })} /></Field>
            </form>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                <Field label="Periode (YYYY-MM)"><input style={inputStyle} value={bulkForm.periode} onChange={(e) => setBulkForm({ ...bulkForm, periode: e.target.value })} placeholder="2026-12" required /></Field>
                <Field label="Tanggal SO"><input style={inputStyle} type="date" value={bulkForm.tanggalSo} onChange={(e) => setBulkForm({ ...bulkForm, tanggalSo: e.target.value })} /></Field>
                <Field label="Catatan (opsional)"><input style={inputStyle} value={bulkForm.catatan} onChange={(e) => setBulkForm({ ...bulkForm, catatan: e.target.value })} /></Field>
              </div>

              <Field label="Cari SKU">
                <input style={inputStyle} value={bulkQuery} onChange={(e) => setBulkQuery(e.target.value)} placeholder="Cari kode / nama barang..." />
              </Field>

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <button type="button" style={buttonGhost} onClick={selectAllFilteredSkus} disabled={busy || filteredBulkSkus.length === 0}>Pilih Semua</button>
                <button type="button" style={buttonGhost} onClick={() => setBulkSelected([])} disabled={busy || bulkSelected.length === 0}>Kosongkan Pilihan</button>
                <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>
                  {bulkSelected.length} / {stockOptions.length} SKU dipilih
                  {bulkQuery.trim() ? ` · ${filteredBulkSkus.length} cocok` : ''}
                </span>
              </div>

              <div style={{ border: '1px solid var(--border-subtle)', borderRadius: 10, maxHeight: 260, overflowY: 'auto', background: 'var(--surface)' }}>
                {filteredBulkSkus.length === 0 ? (
                  <div style={{ padding: '18px 12px', textAlign: 'center', fontSize: 12, color: 'var(--text-subtle)' }}>Tidak ada SKU yang cocok.</div>
                ) : filteredBulkSkus.map((s) => {
                  const checked = bulkSelected.includes(s.kodeBarang);
                  return (
                    <label
                      key={s.kodeBarang}
                      style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 10px', borderBottom: '1px solid var(--border-subtle)', cursor: 'pointer', fontSize: 12, color: 'var(--text-main)' }}
                    >
                      <input type="checkbox" checked={checked} onChange={() => toggleBulkSku(s.kodeBarang)} disabled={busy} />
                      <span>{s.kodeBarang} — {s.namaBarang || '-'}</span>
                    </label>
                  );
                })}
              </div>

              <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
                SKU yang sudah memiliki perintah SO pada periode &amp; tanggal yang sama akan dilewati. Perintah SO baru akan muncul di mobile /m sebagai <b>Belum Dihitung</b>.
              </div>
            </div>
          )}
        </div>
      </DialogModal>

      <DialogModal open={!!editModal} title="Input Hasil SO" description={editModal ? `#${editModal.row.id} · ${editModal.row.kodeBarang}${canViewResults ? ` · sistem ${fmtNum(editModal.row.stokSistem)}` : ''}` : undefined} onClose={() => !actionBusy && setEditModal(null)} onConfirm={() => void submitEdit()} confirmLabel={actionBusy ? 'Menyimpan...' : 'Simpan'} cancelLabel="Batal" busy={actionBusy} maxWidth={560}>
        {editModal && (
          <div style={formGrid}>
            <Field label="Stok Fisik"><input style={inputStyle} type="number" min={0} step="any" value={editModal.stokFisik} onChange={(e) => setEditModal({ ...editModal, stokFisik: e.target.value })} /></Field>
            <Field label="Catatan"><input style={inputStyle} value={editModal.alasanSelisih} onChange={(e) => setEditModal({ ...editModal, alasanSelisih: e.target.value })} /></Field>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={!!reasonModal}
        title="Isi Alasan Selisih"
        description={reasonModal ? `#${reasonModal.row.id} · ${reasonModal.row.kodeBarang} — ${reasonModal.row.namaBarang || '-'} · selisih ${fmtNum(reasonModal.row.selisih)}` : undefined}
        onClose={() => !actionBusy && setReasonModal(null)}
        onConfirm={() => void submitReason()}
        confirmLabel={actionBusy ? 'Menyimpan...' : 'Simpan'}
        cancelLabel="Batal"
        busy={actionBusy}
        confirmDisabled={!reasonModal?.alasanSelisih.trim()}
        maxWidth={560}
      >
        {reasonModal && (
          <div style={formGrid}>
            <div style={{ ...metricBox, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(110px, 1fr))', gap: 8 }}>
              <div><div style={metricLabel}>STOK SISTEM</div><div style={metricValue}>{fmtNum(reasonModal.row.stokSistem)}</div></div>
              <div><div style={metricLabel}>STOK FISIK</div><div style={metricValue}>{fmtNum(reasonModal.row.stokFisik)}</div></div>
              <div><div style={metricLabel}>SELISIH</div><div style={{ ...metricValue, color: selisihColor(reasonModal.row.selisih) }}>{fmtNum(reasonModal.row.selisih)}</div></div>
            </div>
            <Field label="Alasan Selisih">
              <textarea
                style={{ ...inputStyle, minHeight: 90, height: 'auto', resize: 'vertical' }}
                value={reasonModal.alasanSelisih}
                onChange={(e) => setReasonModal({ ...reasonModal, alasanSelisih: e.target.value })}
                placeholder="Jelaskan penyebab selisih dan tindak lanjutnya..."
              />
            </Field>
            <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
              Stok fisik existing ({fmtNum(reasonModal.row.stokFisik)}) dipertahankan; hanya alasan selisih yang diperbarui.
            </div>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={bulkApproveOpen}
        title="Approve Semua (Tanpa Selisih)"
        description="Menyetujui semua baris PENDING tanpa selisih sesuai filter aktif."
        onClose={() => { if (!actionBusy) setBulkApproveOpen(false); }}
        onConfirm={() => void submitBulkApproveNoDiscrepancy()}
        confirmLabel={actionBusy ? 'Memproses...' : 'Approve Semua'}
        cancelLabel="Batal"
        busy={actionBusy}
        confirmDisabled={!canViewResults || (statusFilter !== '' && statusFilter !== 'PENDING')}
        maxWidth={560}
      >
        <div style={{ display: 'grid', gap: 10, fontSize: 12, color: 'var(--text-main)' }}>
          <div style={{ ...metricBox, display: 'grid', gap: 6 }}>
            <div><b>Periode:</b> {allDates ? 'Semua Periode' : (periode || '-')}</div>
            <div><b>Status:</b> {statusFilter || 'Semua'}</div>
            {query ? <div><b>Pencarian:</b> {query}</div> : null}
          </div>
          <div>Maksimal <b>200 baris</b> per proses. Jika kandidat lebih dari 200, persempit filter terlebih dahulu.</div>
          <div style={{ color: 'var(--text-subtle)' }}>
            Server akan <b>re-sync stok sistem</b> sebelum approve. Baris yang ternyata berselisih setelah re-sync akan otomatis <b>dilewati</b>.
          </div>
        </div>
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
              {['OPEN', 'PENDING', 'DISCREPANCY', 'APPROVED', 'REJECTED', 'CANCELLED'].map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </label>
          <label style={{ ...filterLabel, flex: 1, minWidth: 180 }}>Pencarian<input style={inputStyle} value={draftQuery} onChange={(e) => setDraftQuery(e.target.value)} placeholder="Kode / nama / PIC..." /></label>
        </div>
      </DialogModal>

      <ImportModal
        open={importOpen}
        title={importMode === 'perintah' ? 'Import Perintah SO' : 'Import Hasil SO'}
        description={importMode === 'perintah'
          ? 'Upload CSV/XLSX perintah SO. Kosongkan stok_fisik untuk membuat Perintah SO (OPEN / Belum Dihitung); jika diisi, hasil disimpan sebagai PENDING.'
          : 'Upload CSV/XLSX. Stok sistem dihitung per tanggal SO; hasil hitung fisik disimpan sebagai PENDING.'}
        templateName="template_import_opname"
        templateHeaders={['periode', 'tanggal_so', 'kode_barang', 'stok_fisik', 'catatan']}
        templateRows={importMode === 'perintah'
          ? [[thisMonthWita(), todayWitaIso(), 'SKU-001', '', 'Contoh perintah']]
          : [[thisMonthWita(), todayWitaIso(), 'SKU-001', 10, 'Contoh hasil']]}
        onClose={() => setImportOpen(false)}
        onImport={(rows) => onImport(rows, importMode)}
      />
    </section>
  );
}

const filterLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 };
const metricBox: React.CSSProperties = { padding: '8px 10px', borderRadius: 10, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)' };
const metricLabel: React.CSSProperties = { fontSize: 10, fontWeight: 700, color: 'var(--text-subtle)' };
const metricValue: React.CSSProperties = { marginTop: 2, fontSize: 13, fontWeight: 800, color: 'var(--text-main)', fontVariantNumeric: 'tabular-nums' };
const numTd: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const chipStyle: React.CSSProperties = { display: 'inline-block', padding: '3px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)' };
