'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import type { ProcurementItem, StockItem, WarehouseEntity, WorkspaceUser } from './types';
import type { TabularRow } from '@/lib/import-export';
import { downloadCsv, downloadXlsx } from '@/lib/import-export';
import { normalizeWaPhone, shareOrOpenWa } from '@/lib/whatsapp-share';
import ExportGsheetButton from '@/components/ui/ExportGsheetButton';
import ImportModal from './ImportModal';
import SignaturePad from './SignaturePad';
import { Field, StatusPill, buttonGhost, buttonPrimary, formGrid, inputStyle, panel, tableStyle, td, th, todayWitaIso } from './shared';

type LineForm = { key: string; kodeBarang: string; namaBarang: string; qtyOrder: string; hargaSatuan: string };
type ProcForm = {
  noPoSupplier: string;
  tanggalPengajuan: string;
  perihal: string;
  supplier: string;
  estimasiTiba: string;
  catatan: string;
  jenisDokumen: 'TANPA_KESEPAKATAN' | 'DENGAN_KESEPAKATAN';
  pihakPertamaNama: string;
  pihakPertamaJabatan: string;
  pihakKeduaNama: string;
  pihakKeduaJabatan: string;
  persenDp: string;
  lamaPengerjaanHari: string;
  dendaPerUnit: string;
  catatanKesepakatan: string;
  ttdPihakPertama: string;
  ttdPihakKedua: string;
  items: LineForm[];
};
type View = 'menu' | 'create' | 'approval' | 'active' | 'history';
type MenuKey = Exclude<View, 'menu'> | 'supplier';
type IconName = 'plus' | 'clock' | 'truck' | 'archive' | 'supplier';
type SupplierItem = { id: number; kodeSupplier: string; namaSupplier: string; picVendor: string | null; jabatanAtauUsaha: string | null; noTelp: string | null; alamat: string | null; catatan: string | null };

const LEGAL_NAME: Record<WarehouseEntity, string> = {
  EPIC: 'CV EDUKASI PRATAMA INSAN CEMERLANG',
  GEA: 'PT GUDANG EDUKASI ANAK',
};

const MENU: Array<{ key: MenuKey; label: string; desc: string; icon: IconName }> = [
  { key: 'create', label: 'Ajukan PR / PO Baru', desc: 'Buat pengajuan multi-item (PR/SK) atau import CSV/XLSX.', icon: 'plus' },
  { key: 'approval', label: 'Menunggu Approval', desc: 'Review, approve, reject, atau cancel PO PENDING_APPROVAL.', icon: 'clock' },
  { key: 'active', label: 'PO Aktif & Berjalan', desc: 'Pantau PO APPROVED/ON_PROGRESS/PARTIAL, cetak & kirim.', icon: 'truck' },
  { key: 'history', label: 'Riwayat & Rekap Pengajuan', desc: 'Arsip COMPLETED/REJECTED/CANCELLED + export & cetak.', icon: 'archive' },
  { key: 'supplier', label: 'Master Supplier', desc: 'Kelola supplier/vendor: PIC, jabatan, telepon, alamat.', icon: 'supplier' },
];

const VIEW_TITLE: Record<Exclude<View, 'menu'>, string> = {
  create: 'Ajukan PR / PO Baru',
  approval: 'Menunggu Approval',
  active: 'PO Aktif & Berjalan',
  history: 'Riwayat & Rekap Pengajuan',
};

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (name) {
    case 'plus': return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 8v8M8 12h8" /></svg>;
    case 'clock': return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
    case 'truck': return <svg {...common}><path d="M3 7h11v8H3z" /><path d="M14 10h4l3 3v2h-7v-5Z" /><circle cx="8" cy="18" r="2" /><circle cx="18" cy="18" r="2" /></svg>;
    case 'archive': return <svg {...common}><rect x="3" y="4" width="18" height="4" rx="1" /><path d="M5 8v12h14V8" /><path d="M10 12h4" /></svg>;
    case 'supplier': return <svg {...common}><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></svg>;
  }
}

function makeLineKey() { return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`; }
function emptyLine(): LineForm { return { key: makeLineKey(), kodeBarang: '', namaBarang: '', qtyOrder: '', hargaSatuan: '' }; }
function makeEmptyForm(): ProcForm {
  return {
    noPoSupplier: '',
    tanggalPengajuan: todayWitaIso(),
    perihal: '',
    supplier: '',
    estimasiTiba: '',
    catatan: '',
    jenisDokumen: 'TANPA_KESEPAKATAN',
    pihakPertamaNama: '',
    pihakPertamaJabatan: '',
    pihakKeduaNama: '-',
    pihakKeduaJabatan: '-',
    persenDp: '0',
    lamaPengerjaanHari: '0',
    dendaPerUnit: '',
    catatanKesepakatan: '',
    ttdPihakPertama: '',
    ttdPihakKedua: '',
    items: [emptyLine()],
  };
}
function canManageUsersRole(role: string) { return ['SPV', 'SUPERVISOR', 'HOD', 'SUPER_ADMIN'].includes(String(role || '').toUpperCase()); }
function canCreateRole(role: string) { return ['STAFF', 'FINANCE', 'SPV', 'SUPERVISOR', 'HOD', 'SUPER_ADMIN'].includes(String(role || '').toUpperCase()); }
function fmtRupiah(n: number) { if (!Number.isFinite(n)) return 'Rp 0'; return `Rp ${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`; }
function fmtNum(n: number) { if (!Number.isFinite(n)) return '0'; return n.toLocaleString('id-ID', { maximumFractionDigits: 3 }); }
function toNum(v: unknown): number { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) ? n : 0; }

function fileToPngDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || 480;
          canvas.height = img.naturalHeight || 140;
          const ctx = canvas.getContext('2d');
          if (!ctx) { reject(new Error('Canvas tidak didukung browser.')); return; }
          ctx.drawImage(img, 0, 0);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          reject(new Error('Gagal mengonversi gambar.'));
        }
      };
      img.onerror = () => reject(new Error('File gambar tidak valid.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsDataURL(file);
  });
}

type SignatureMode = 'canvas' | 'upload' | 'none';

function SignatureField({
  label,
  value,
  onChange,
  nameLine,
  roleLine,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  nameLine: string;
  roleLine?: string;
  disabled?: boolean;
}) {
  const [mode, setMode] = useState<SignatureMode>('canvas');
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function handleUpload(file: File) {
    setUploadError(null);
    try {
      onChange(await fileToPngDataUrl(file));
    } catch (e: any) {
      setUploadError(e?.message || 'Gagal memproses gambar.');
    }
  }

  function modeBtn(m: SignatureMode, text: string) {
    return (
      <button
        type="button"
        onClick={() => { setUploadError(null); if (m === 'none') onChange(''); setMode(m); }}
        disabled={disabled}
        style={{
          padding: '5px 10px',
          borderRadius: 999,
          fontSize: 11,
          fontWeight: 700,
          cursor: disabled ? 'not-allowed' : 'pointer',
          border: `1px solid ${mode === m ? 'var(--brand-primary)' : 'var(--border-strong)'}`,
          background: mode === m ? 'var(--brand-soft)' : 'var(--surface)',
          color: mode === m ? 'var(--brand-primary)' : 'var(--text-muted)',
        }}
      >{text}</button>
    );
  }

  return (
    <div style={{ display: 'grid', gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 700 }}>{label}</span>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {modeBtn('canvas', 'Gambar (Canvas)')}
          {modeBtn('upload', 'Upload Gambar')}
          {modeBtn('none', 'Kosongkan / Hapus')}
        </div>
      </div>

      {mode === 'canvas' && (
        <SignaturePad label="Area tanda tangan" hint="Gambar dengan mouse atau sentuhan." value={value} onChange={(v) => onChange(v || '')} disabled={disabled} />
      )}

      {mode === 'upload' && (
        <div style={{ display: 'grid', gap: 8 }}>
          <input
            type="file"
            accept="image/png,image/jpeg"
            disabled={disabled}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleUpload(f); e.currentTarget.value = ''; }}
            style={{ ...inputStyle, padding: 8, height: 'auto', minHeight: 38 }}
          />
          {uploadError ? <span style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 600 }}>{uploadError}</span> : null}
          {value ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={value} alt="Preview tanda tangan" style={{ maxHeight: 70, maxWidth: 220, objectFit: 'contain', background: '#fff', border: '1px solid var(--border-subtle)', borderRadius: 8, padding: 4 }} />
              <button type="button" className="wms-btn" onClick={() => onChange('')} disabled={disabled} style={{ minHeight: 30, padding: '4px 10px', fontSize: 11 }}>Hapus</button>
            </div>
          ) : null}
        </div>
      )}

      {mode === 'none' && (
        <div style={{ fontSize: 11, color: 'var(--text-subtle)', padding: '8px 10px', border: '1px dashed var(--border-subtle)', borderRadius: 8 }}>
          Tanda tangan dikosongkan (tidak akan dicetak).
        </div>
      )}

      <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 6 }}>
        <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--text-main)' }}>{nameLine || '-'}</div>
        {roleLine ? <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{roleLine}</div> : null}
      </div>
    </div>
  );
}

const DETAIL_PAGE_SIZE = 10;
const LIST_PAGE_SIZE = 10;
const ACTIVE_STATUSES = ['APPROVED', 'ON_PROGRESS', 'PARTIAL'] as const;
const HISTORY_STATUSES = ['COMPLETED', 'REJECTED', 'CANCELLED'] as const;

export default function ProcurementTab({
  entity, color, busy, postJson, pushToast, setBusy, onReload, stockOptions, user,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  postJson: (url: string, method: string, body: any) => Promise<any>;
  pushToast: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  setBusy: (v: boolean) => void;
  onReload?: () => Promise<void>;
  stockOptions: StockItem[];
  user: WorkspaceUser;
}) {
  const manager = canManageUsersRole(user.role);
  const canCreate = canCreateRole(user.role);
  const entityLabel = entity === 'EPIC' ? 'CV. EPIC' : 'PT. GEA';
  const entityLegalName = LEGAL_NAME[entity];
  const apiBase = `/api/warehouse/${entity.toLowerCase()}/procurement`;
  const supplierApi = `/api/warehouse/${entity.toLowerCase()}/suppliers`;

  const [view, setView] = useState<View>('menu');
  const [rows, setRows] = useState<ProcurementItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [draftQuery, setDraftQuery] = useState('');
  const [historyFilter, setHistoryFilter] = useState<'ALL_HISTORY' | 'COMPLETED' | 'REJECTED' | 'CANCELLED' | 'ALL'>('ALL_HISTORY');
  const [historyFilterDraft, setHistoryFilterDraft] = useState<typeof historyFilter>('ALL_HISTORY');
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [page, setPage] = useState(1);

  const [form, setForm] = useState<ProcForm>(makeEmptyForm());
  const [importOpen, setImportOpen] = useState(false);
  const [detail, setDetail] = useState<ProcurementItem | null>(null);
  const [detailPage, setDetailPage] = useState(1);
  const [rejectReason, setRejectReason] = useState('');
  const [detailActionBusy, setDetailActionBusy] = useState<'approve' | 'reject' | 'cancel' | null>(null);
  const [linkDriveInput, setLinkDriveInput] = useState('');
  const [waPhone, setWaPhone] = useState('');
  const [savingLink, setSavingLink] = useState(false);
  const [detailTtdPihakPertama, setDetailTtdPihakPertama] = useState('');
  const [detailTtdPihakKedua, setDetailTtdPihakKedua] = useState('');
  const [savingTtd, setSavingTtd] = useState(false);

  const [suppliers, setSuppliers] = useState<SupplierItem[]>([]);
  const [supplierModalOpen, setSupplierModalOpen] = useState(false);
  const [supplierQuery, setSupplierQuery] = useState('');
  const [supplierFormOpen, setSupplierFormOpen] = useState(false);
  const [supplierEditingId, setSupplierEditingId] = useState<number | null>(null);
  const [supplierForm, setSupplierForm] = useState({ kodeSupplier: '', namaSupplier: '', picVendor: '', jabatanAtauUsaha: '', noTelp: '', alamat: '', catatan: '' });
  const [supplierBusy, setSupplierBusy] = useState(false);

  const loadRows = useCallback(async (opts?: { silent?: boolean; q?: string }) => {
    if (!opts?.silent) setLoading(true);
    try {
      const qs = new URLSearchParams();
      const qv = (opts?.q ?? query).trim();
      if (qv) qs.set('q', qv);
      qs.set('limit', '300');
      const res = await fetch(`${apiBase}?${qs.toString()}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json?.ok) throw new Error(json?.error || 'Gagal memuat pengajuan order.');
      setRows(Array.isArray(json.rows) ? (json.rows as ProcurementItem[]) : []);
    } catch (e: any) {
      if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat pengajuan order.');
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, [apiBase, query, pushToast]);

  useEffect(() => { void loadRows(); }, [loadRows]);
  useEffect(() => { setPage(1); }, [view, query, historyFilter]);

  const refreshAll = useCallback(async () => {
    await loadRows({ silent: true });
    if (onReload) await onReload();
  }, [loadRows, onReload]);

  const loadSuppliers = useCallback(async () => {
    try {
      const res = await fetch(supplierApi, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json?.ok) setSuppliers(Array.isArray(json.rows) ? (json.rows as SupplierItem[]) : []);
    } catch {
      /* master supplier opsional: gagal muat tidak memblokir form */
    }
  }, [supplierApi]);

  useEffect(() => { void loadSuppliers(); }, [loadSuppliers]);

  const skuOptions = useMemo<SearchableOption[]>(() => stockOptions.map((s) => ({
    value: s.kodeBarang,
    label: `${s.kodeBarang} — ${s.namaBarang}`,
    subLabel: `Stok: ${s.saldo} ${s.satuan || 'Pcs'} · HPP: ${fmtRupiah(Number(s.hppSatuan ?? s.avgCostFifo ?? 0))}`,
    keywords: `${s.namaBarang} ${s.kodeBarang} ${s.kategori || ''}`,
  })), [stockOptions]);

  const supplierOptions = useMemo<SearchableOption[]>(() => suppliers.map((s) => ({
    value: s.namaSupplier,
    label: s.namaSupplier,
    subLabel: [s.kodeSupplier, s.picVendor, s.jabatanAtauUsaha].filter(Boolean).join(' · '),
    keywords: `${s.kodeSupplier} ${s.picVendor || ''} ${s.jabatanAtauUsaha || ''} ${s.noTelp || ''}`,
  })), [suppliers]);

  const filteredSuppliers = useMemo(() => {
    const q = supplierQuery.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter((s) => `${s.kodeSupplier} ${s.namaSupplier} ${s.picVendor || ''} ${s.jabatanAtauUsaha || ''} ${s.noTelp || ''}`.toLowerCase().includes(q));
  }, [suppliers, supplierQuery]);

  const totalQtyPreview = useMemo(() => form.items.reduce((a, it) => a + Math.max(0, toNum(it.qtyOrder)), 0), [form.items]);
  const totalNilaiPreview = useMemo(() => Math.round((form.items.reduce((a, it) => a + Math.max(0, toNum(it.qtyOrder)) * Math.max(0, toNum(it.hargaSatuan)), 0) + Number.EPSILON) * 100) / 100, [form.items]);
  const persenDpPreview = useMemo(() => {
    const n = Number(form.persenDp);
    if (!Number.isFinite(n)) return form.jenisDokumen === 'DENGAN_KESEPAKATAN' ? 50 : 0;
    return Math.min(100, Math.max(0, n));
  }, [form.persenDp, form.jenisDokumen]);
  const nominalDpPreview = useMemo(() => Math.round((totalNilaiPreview * persenDpPreview) / 100), [totalNilaiPreview, persenDpPreview]);
  const lamaPengerjaanPreview = useMemo(() => {
    const n = Number(form.lamaPengerjaanHari);
    if (!Number.isFinite(n) || n < 0) return form.jenisDokumen === 'DENGAN_KESEPAKATAN' ? 21 : 0;
    return Math.trunc(n);
  }, [form.lamaPengerjaanHari, form.jenisDokumen]);
  const tanggalJatuhTempoPreview = useMemo(() => {
    const m = String(form.tanggalPengajuan || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '-';
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (!Number.isFinite(d.getTime())) return '-';
    d.setUTCDate(d.getUTCDate() + lamaPengerjaanPreview);
    const y = d.getUTCFullYear();
    const mo = String(d.getUTCMonth() + 1).padStart(2, '0');
    const day = String(d.getUTCDate()).padStart(2, '0');
    return `${y}-${mo}-${day}`;
  }, [form.tanggalPengajuan, lamaPengerjaanPreview]);

  const counts = useMemo(() => {
    const pending = rows.filter((r) => String(r.status || '').toUpperCase() === 'PENDING_APPROVAL').length;
    const active = rows.filter((r) => ACTIVE_STATUSES.includes(String(r.status || '').toUpperCase() as any)).length;
    const history = rows.filter((r) => HISTORY_STATUSES.includes(String(r.status || '').toUpperCase() as any)).length;
    const totalNilai = rows.filter((r) => String(r.status || '').toUpperCase() !== 'CANCELLED').reduce((a, r) => a + toNum(r.totalNilai), 0);
    return { pending, active, history, total: rows.length, totalNilai };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    let base = rows;
    if (view === 'approval') base = rows.filter((r) => String(r.status || '').toUpperCase() === 'PENDING_APPROVAL');
    else if (view === 'active') base = rows.filter((r) => ACTIVE_STATUSES.includes(String(r.status || '').toUpperCase() as any));
    else if (view === 'history') {
      if (historyFilter === 'ALL_HISTORY') base = rows.filter((r) => HISTORY_STATUSES.includes(String(r.status || '').toUpperCase() as any));
      else if (historyFilter !== 'ALL') base = rows.filter((r) => String(r.status || '').toUpperCase() === historyFilter);
    }
    if (!q) return base;
    return base.filter((r) => [r.noPoSupplier, r.supplier, r.perihal, r.kodeBarang, r.namaBarang, r.status].some((v) => String(v || '').toLowerCase().includes(q)));
  }, [rows, view, query, historyFilter]);

  const paged = useMemo(() => paginate(filteredRows, page, LIST_PAGE_SIZE), [filteredRows, page]);

  const kpis = useMemo(() => {
    const base = filteredRows;
    const pending = base.filter((r) => String(r.status || '').toUpperCase() === 'PENDING_APPROVAL').length;
    const done = base.filter((r) => String(r.status || '').toUpperCase() === 'COMPLETED').length;
    const rejected = base.filter((r) => String(r.status || '').toUpperCase() === 'REJECTED').length;
    const totalQty = base.reduce((a, r) => a + toNum(r.totalQty ?? r.qtyOrder), 0);
    const totalNilai = base.filter((r) => String(r.status || '').toUpperCase() !== 'CANCELLED').reduce((a, r) => a + toNum(r.totalNilai), 0);
    return { count: base.length, pending, done, rejected, totalQty, totalNilai };
  }, [filteredRows]);

  function openDetail(r: ProcurementItem) {
    setDetail(r);
    setDetailPage(1);
    setRejectReason('');
    setLinkDriveInput(r.linkDrivePdf || '');
    setDetailTtdPihakPertama(r.ttdPihakPertama || '');
    setDetailTtdPihakKedua(r.ttdPihakKedua || '');
    setWaPhone('');
  }
  function openView(next: View) {
    setView(next);
    setPage(1);
    if (next === 'create') setForm({ ...makeEmptyForm(), pihakPertamaNama: user.namaLengkap || '' });
    if (next !== 'history') { setHistoryFilter('ALL_HISTORY'); setHistoryFilterDraft('ALL_HISTORY'); }
  }

  function openMenu(key: MenuKey) {
    if (key === 'supplier') { setSupplierModalOpen(true); void loadSuppliers(); return; }
    openView(key);
  }

  function openSupplierForm(s?: SupplierItem) {
    setSupplierEditingId(s?.id ?? null);
    setSupplierForm({
      kodeSupplier: s?.kodeSupplier ?? '',
      namaSupplier: s?.namaSupplier ?? '',
      picVendor: s?.picVendor ?? '',
      jabatanAtauUsaha: s?.jabatanAtauUsaha ?? '',
      noTelp: s?.noTelp ?? '',
      alamat: s?.alamat ?? '',
      catatan: s?.catatan ?? '',
    });
    setSupplierFormOpen(true);
  }

  async function saveSupplier() {
    const namaSupplier = supplierForm.namaSupplier.trim();
    if (!namaSupplier) { pushToast('error', 'Nama supplier wajib diisi.'); return; }
    setSupplierBusy(true);
    try {
      await postJson(supplierApi, supplierEditingId ? 'PATCH' : 'POST', { ...(supplierEditingId ? { id: supplierEditingId } : {}), ...supplierForm, namaSupplier });
      pushToast('success', supplierEditingId ? 'Supplier berhasil diperbarui.' : 'Supplier berhasil ditambahkan.');
      setSupplierFormOpen(false);
      await loadSuppliers();
    } catch (e: any) {
      pushToast('error', e.message || 'Gagal menyimpan supplier.');
    } finally {
      setSupplierBusy(false);
    }
  }

  async function deleteSupplier(s: SupplierItem) {
    if (!window.confirm(`Hapus supplier "${s.namaSupplier}"?`)) return;
    setSupplierBusy(true);
    try {
      await postJson(supplierApi, 'DELETE', { id: s.id });
      pushToast('success', 'Supplier berhasil dihapus.');
      await loadSuppliers();
    } catch (e: any) {
      pushToast('error', e.message || 'Gagal menghapus supplier.');
    } finally {
      setSupplierBusy(false);
    }
  }

  function chooseJenisDokumen(jenis: 'TANPA_KESEPAKATAN' | 'DENGAN_KESEPAKATAN') {
    setForm((p) => {
      const sup = suppliers.find((s) => s.namaSupplier === p.supplier);
      return {
        ...p,
        jenisDokumen: jenis,
        pihakKeduaNama: jenis === 'DENGAN_KESEPAKATAN' ? (sup?.picVendor || (p.pihakKeduaNama === '-' ? '' : p.pihakKeduaNama)) : '-',
        pihakKeduaJabatan: jenis === 'DENGAN_KESEPAKATAN' ? (sup?.jabatanAtauUsaha || (p.pihakKeduaJabatan === '-' ? '' : p.pihakKeduaJabatan)) : '-',
        persenDp: jenis === 'DENGAN_KESEPAKATAN' ? (p.persenDp === '0' || !p.persenDp ? '50' : p.persenDp) : '0',
        lamaPengerjaanHari: jenis === 'DENGAN_KESEPAKATAN' ? (p.lamaPengerjaanHari === '0' || !p.lamaPengerjaanHari ? '21' : p.lamaPengerjaanHari) : '0',
      };
    });
  }

  function onSelectSupplier(name: string, opt: SearchableOption | null) {
    const sup = suppliers.find((s) => s.namaSupplier === (opt?.value ?? name));
    setForm((p) => ({
      ...p,
      supplier: name,
      ...(sup && p.jenisDokumen === 'DENGAN_KESEPAKATAN'
        ? { pihakKeduaNama: sup.picVendor || p.pihakKeduaNama, pihakKeduaJabatan: sup.jabatanAtauUsaha || p.pihakKeduaJabatan }
        : {}),
    }));
  }

  const setLine = (key: string, patch: Partial<LineForm>) => setForm((p) => ({ ...p, items: p.items.map((it) => (it.key === key ? { ...it, ...patch } : it)) }));
  const addLine = () => setForm((p) => ({ ...p, items: [...p.items, emptyLine()] }));
  const removeLine = (key: string) => setForm((p) => ({ ...p, items: p.items.length <= 1 ? p.items : p.items.filter((it) => it.key !== key) }));
  const onSelectSku = (key: string, code: string) => {
    const sku = stockOptions.find((s) => s.kodeBarang === code);
    const hpp = sku ? Number(sku.hppSatuan ?? sku.avgCostFifo ?? 0) : 0;
    setLine(key, {
      kodeBarang: code,
      namaBarang: sku?.namaBarang || '',
      ...(sku ? { hargaSatuan: String(Math.round((hpp + Number.EPSILON) * 100) / 100) } : {}),
    });
  };
  async function submitProc(e: React.FormEvent) {
    e.preventDefault();
    if (!canCreate) { pushToast('error', 'Role Anda tidak dapat membuat pengajuan order.'); return; }
    if (form.items.length === 0) { pushToast('error', 'Minimal 1 item pengajuan.'); return; }
    for (let i = 0; i < form.items.length; i++) {
      const it = form.items[i];
      if (!it.kodeBarang.trim()) { pushToast('error', `Item #${i + 1}: SKU wajib dipilih.`); return; }
      const qty = Number(it.qtyOrder);
      if (!Number.isFinite(qty) || qty <= 0) { pushToast('error', `Item #${i + 1}: Qty harus lebih dari 0.`); return; }
      const harga = it.hargaSatuan === '' ? 0 : Number(it.hargaSatuan);
      if (!Number.isFinite(harga) || harga < 0) { pushToast('error', `Item #${i + 1}: Harga tidak valid.`); return; }
    }
    if (form.jenisDokumen === 'DENGAN_KESEPAKATAN' && !form.pihakKeduaNama.trim()) { pushToast('error', 'Nama pihak kedua wajib diisi untuk dokumen Dengan Kesepakatan.'); return; }
    setBusy(true);
    try {
      await postJson(apiBase, 'POST', {
        noPoSupplier: form.noPoSupplier.trim() || undefined,
        tanggalPengajuan: form.tanggalPengajuan,
        perihal: form.perihal,
        supplier: form.supplier,
        estimasiTiba: form.estimasiTiba,
        catatan: form.catatan,
        jenisDokumen: form.jenisDokumen,
        pihakPertamaNama: form.pihakPertamaNama,
        pihakPertamaJabatan: form.pihakPertamaJabatan,
        pihakKeduaNama: form.jenisDokumen === 'DENGAN_KESEPAKATAN' ? form.pihakKeduaNama : '-',
        pihakKeduaJabatan: form.jenisDokumen === 'DENGAN_KESEPAKATAN' ? form.pihakKeduaJabatan : '-',
        persenDp: form.persenDp === '' ? (form.jenisDokumen === 'DENGAN_KESEPAKATAN' ? 50 : 0) : Number(form.persenDp),
        lamaPengerjaanHari: form.lamaPengerjaanHari === '' ? (form.jenisDokumen === 'DENGAN_KESEPAKATAN' ? 21 : 0) : Number(form.lamaPengerjaanHari),
        dendaPerUnit: form.dendaPerUnit === '' ? 0 : Number(form.dendaPerUnit),
        catatanKesepakatan: form.catatanKesepakatan,
        ttdPihakPertama: form.ttdPihakPertama || undefined,
        ttdPihakKedua: form.ttdPihakKedua || undefined,
        items: form.items.map((it) => ({ kodeBarang: it.kodeBarang.trim(), namaBarang: it.namaBarang.trim() || undefined, qtyOrder: Number(it.qtyOrder), hargaSatuan: it.hargaSatuan === '' ? 0 : Number(it.hargaSatuan) })),
      });
      pushToast('success', `Pengajuan order berhasil dibuat (${form.items.length} item, menunggu approval).`);
      setForm(makeEmptyForm());
      await refreshAll();
      setView('approval');
    } catch (err: any) {
      pushToast('error', err.message || 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  async function runDetailAction(action: 'approve' | 'reject' | 'cancel') {
    if (!detail) return;
    if (action === 'reject' && !rejectReason.trim()) { pushToast('error', 'Alasan penolakan wajib diisi.'); return; }
    if (action === 'cancel' && !rejectReason.trim()) { pushToast('error', 'Alasan pembatalan wajib diisi.'); return; }
    setDetailActionBusy(action);
    setBusy(true);
    try {
      const body: any = { id: detail.id, action };
      if (action === 'reject') body.alasanTolak = rejectReason.trim();
      if (action === 'cancel') body.alasan = rejectReason.trim();
      const res = await postJson(apiBase, 'PATCH', body);
      const label = action === 'approve' ? 'disetujui' : action === 'reject' ? 'ditolak' : 'dibatalkan';
      pushToast('success', `PO ${detail.noPoSupplier} berhasil ${label}.`);
      const updated = res?.row as ProcurementItem | undefined;
      if (updated) {
        setDetail(updated);
        setDetailPage(1);
        setLinkDriveInput(updated.linkDrivePdf || '');
        setDetailTtdPihakPertama(updated.ttdPihakPertama || '');
        setDetailTtdPihakKedua(updated.ttdPihakKedua || '');
      }
      setRejectReason('');
      await refreshAll();
    } catch (err: any) {
      pushToast('error', err.message || 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
      setDetailActionBusy(null);
    }
  }

  async function saveDriveLink() {
    if (!detail) return;
    setSavingLink(true);
    try {
      const res = await postJson(apiBase, 'PATCH', { id: detail.id, action: 'update', linkDrivePdf: linkDriveInput.trim() });
      const updated = res?.row as ProcurementItem | undefined;
      if (updated) { setDetail(updated); setLinkDriveInput(updated.linkDrivePdf || ''); setDetailTtdPihakPertama(updated.ttdPihakPertama || ''); setDetailTtdPihakKedua(updated.ttdPihakKedua || ''); }
      pushToast('success', 'Link PDF Google Drive berhasil disimpan.');
      await refreshAll();
    } catch (err: any) {
      pushToast('error', err.message || 'Gagal menyimpan link.');
    } finally {
      setSavingLink(false);
    }
  }

  async function saveSignatures() {
    if (!detail) return;
    setSavingTtd(true);
    try {
      const res = await postJson(apiBase, 'PATCH', {
        id: detail.id,
        action: 'signature',
        ttdPihakPertama: detailTtdPihakPertama || '',
        ttdPihakKedua: detailTtdPihakKedua || '',
      });
      const updated = res?.row as ProcurementItem | undefined;
      if (updated) {
        setDetail(updated);
        setDetailTtdPihakPertama(updated.ttdPihakPertama || '');
        setDetailTtdPihakKedua(updated.ttdPihakKedua || '');
      }
      pushToast('success', 'Tanda tangan digital berhasil disimpan.');
      await refreshAll();
    } catch (err: any) {
      pushToast('error', err.message || 'Gagal menyimpan tanda tangan.');
    } finally {
      setSavingTtd(false);
    }
  }

  const detailItems = useMemo(() => {
    if (!detail) return [];
    if (detail.items && detail.items.length > 0) return detail.items;
    return [{ id: 0, pengajuanId: detail.id, kodeBarang: detail.kodeBarang, namaBarang: detail.namaBarang, qtyOrder: detail.qtyOrder, qtyTerealisasi: detail.qtyTerealisasi, hargaSatuan: detail.hargaSatuan, totalNilai: detail.totalNilai }];
  }, [detail]);
  const detailPaged = useMemo(() => paginate(detailItems, detailPage, DETAIL_PAGE_SIZE), [detailItems, detailPage]);
  const detailTotalQty = useMemo(() => detailItems.reduce((a, it) => a + toNum(it.qtyOrder), 0), [detailItems]);
  const detailTotalNilai = useMemo(() => detailItems.reduce((a, it) => a + toNum(it.totalNilai), 0), [detailItems]);

  async function openWhatsApp() {
    if (!detail) return;
    const companyName = entity === 'EPIC' ? 'CV. EPIC' : 'PT. GUDANG EDUKASI ANAK';
    const docType = detail.jenisDokumen === 'DENGAN_KESEPAKATAN' ? 'Surat Kesepakatan' : 'Pengajuan Order';
    const totalQty = detailTotalQty || toNum(detail.totalQty ?? detail.qtyOrder);
    const lines = [
      `Halo ${detail.supplier || detail.pihakKeduaNama || 'Bapak/Ibu'},`,
      '',
      `Berikut kami sampaikan ${docType} dari ${companyName}:`,
      `- No: ${detail.noPoSupplier}`,
      `- Perihal: ${detail.perihal || '-'}`,
      `- Tanggal: ${detail.tanggalPengajuan}`,
      `- Jumlah item: ${detailItems.length} SKU`,
      `- Total qty: ${fmtNum(totalQty)} unit`,
      `- Status: ${detail.status}`,
    ];
    const rawLink = String(detail.linkDrivePdf || '').trim();
    const validLink = /^https:\/\//i.test(rawLink) ? rawLink : '';
    if (!rawLink) {
      lines.push('- Link PDF: (menyusul / silakan lampirkan PDF)');
      pushToast('warning', 'Link PDF Google Drive masih kosong. Pesan dikirim tanpa link PDF; unggah PDF ke Drive lalu simpan link-nya.');
    } else if (!validLink) {
      lines.push('- Link PDF: (link tidak valid)');
      pushToast('warning', 'Link PDF harus diawali https://. Perbaiki Link PDF Google Drive sebelum mengirim ulang.');
    } else {
      lines.push(`- Link PDF: ${validLink}`);
    }
    lines.push('', 'Mohon konfirmasi penerimaan dokumen ini. Terima kasih.');
    const phone = normalizeWaPhone(waPhone);
    if (waPhone.trim() && !phone) {
      pushToast('warning', 'Nomor WA tidak valid (gunakan 10-15 digit). Pesan akan dibuka tanpa nomor tujuan.');
    }
    const outcome = await shareOrOpenWa({
      title: `${docType} ${detail.noPoSupplier}`,
      text: lines.join('\n'),
      phone: phone || undefined,
    });
    if (outcome === 'copied') {
      pushToast('info', 'Pesan terlalu panjang; disalin ke clipboard. Tempel di WhatsApp.');
    } else if (outcome === 'blocked') {
      pushToast('error', 'Tidak dapat membuka WhatsApp otomatis. Salin pesan secara manual.');
    }
  }
  function exportRowsCsv() {
    const headers = ['Tanggal', 'No PO', 'Jenis', 'Perihal', 'Supplier', 'Total Qty', 'Total Nilai', 'Status', 'Approved By', 'Catatan'];
    const data = filteredRows.map((r) => [r.tanggalPengajuan, r.noPoSupplier, r.jenisDokumen, r.perihal || '', r.supplier || '', toNum(r.totalQty ?? r.qtyOrder), toNum(r.totalNilai), r.status, r.approvedBy || '', r.catatan || '']);
    downloadCsv(`procurement_${entity.toLowerCase()}_${view}.csv`, headers, data);
  }
  function exportRowsXlsx() {
    const headers = ['Tanggal', 'No PO', 'Jenis', 'Perihal', 'Supplier', 'Total Qty', 'Total Nilai', 'Status', 'Approved By', 'Catatan'];
    const data = filteredRows.map((r) => [r.tanggalPengajuan, r.noPoSupplier, r.jenisDokumen, r.perihal || '', r.supplier || '', toNum(r.totalQty ?? r.qtyOrder), toNum(r.totalNilai), r.status, r.approvedBy || '', r.catatan || '']);
    downloadXlsx(`procurement_${entity.toLowerCase()}_${view}.xlsx`, 'Procurement', headers, data);
  }
  function printRows() {
    const title = `Riwayat & Rekap Pengajuan - ${entityLegalName}`;
    const rowsHtml = filteredRows.map((r) => `<tr>
      <td>${r.tanggalPengajuan || '-'}</td><td>${r.noPoSupplier || '-'}</td><td>${r.jenisDokumen === 'DENGAN_KESEPAKATAN' ? 'SK' : 'PR'}</td>
      <td>${(r.perihal || '-').replace(/</g, '&lt;')}</td><td>${(r.supplier || '-').replace(/</g, '&lt;')}</td>
      <td style="text-align:right">${fmtNum(toNum(r.totalQty ?? r.qtyOrder))}</td><td style="text-align:right">${fmtRupiah(toNum(r.totalNilai))}</td>
      <td>${r.status || '-'}</td></tr>`).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"/><title>${title}</title>
      <style>body{font-family:Arial,sans-serif;padding:24px;color:#111}h1{font-size:18px;margin:0 0 4px}p{font-size:12px;color:#555;margin:0 0 12px}
      table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #cbd5e1;padding:6px;vertical-align:top}th{background:#f1f5f9;text-align:left}
      @media print{@page{size:A4 landscape;margin:10mm}}</style></head><body>
      <h1>${title}</h1><p>Filter: ${historyFilter === 'ALL_HISTORY' ? 'Arsip (COMPLETED/REJECTED/CANCELLED)' : historyFilter} · Total: ${filteredRows.length} dokumen</p>
      <table><thead><tr><th>Tanggal</th><th>No PO</th><th>Jenis</th><th>Perihal</th><th>Supplier</th><th>Qty</th><th>Nilai</th><th>Status</th></tr></thead><tbody>${rowsHtml}</tbody></table>
      <script>window.onload=()=>{window.print();}</script></body></html>`;
    const w = window.open('', '_blank');
    if (!w) { pushToast('error', 'Popup diblokir browser. Izinkan popup untuk cetak.'); return; }
    w.document.open(); w.document.write(html); w.document.close();
  }

  const activeFilterChips: string[] = [];
  if (view === 'approval') activeFilterChips.push('Status: PENDING_APPROVAL');
  if (view === 'active') activeFilterChips.push('Status: APPROVED, ON_PROGRESS, PARTIAL');
  if (view === 'history') activeFilterChips.push(`Status: ${historyFilter === 'ALL_HISTORY' ? 'COMPLETED/REJECTED/CANCELLED' : historyFilter}`);
  if (query.trim()) activeFilterChips.push(`Cari: "${query.trim()}"`);

  const busyAny = busy || loading;
  return (
    <section style={{ marginTop: 14 }}>
      <style>{PROC_CSS}</style>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        {view !== 'menu' && (
          <button type="button" style={buttonGhost} onClick={() => setView('menu')}>← Kembali</button>
        )}
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)' }}>
          Pengajuan / Procurement{view !== 'menu' ? ` / ${VIEW_TITLE[view]}` : ''}
        </div>
        <span style={{ fontSize: 10, fontWeight: 800, color, background: 'var(--brand-soft)', border: '1px solid var(--brand-border)', borderRadius: 999, padding: '2px 8px' }}>{entityLabel}</span>
        <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-subtle)' }}>{user.namaLengkap}</span>
      </div>

      {view === 'menu' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
          {MENU.map((m) => {
            const meta = m.key === 'create' ? 'PR / SK · multi-item'
              : m.key === 'approval' ? `${counts.pending} menunggu approval`
                : m.key === 'active' ? `${counts.active} dokumen aktif`
                  : m.key === 'history' ? `${counts.history} arsip`
                    : `${suppliers.length} supplier`;
            return (
              <button
                key={m.key}
                type="button"
                onClick={() => openMenu(m.key)}
                style={{ ...panel, padding: '16px 16px', textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 8, border: '1px solid var(--border-subtle)' }}
              >
                <span style={{ width: 40, height: 40, borderRadius: 10, background: 'var(--brand-soft)', border: '1px solid var(--brand-border)', color, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={m.icon} />
                </span>
                <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>{m.label}</div>
                <div style={{ fontSize: 12, color: 'var(--text-subtle)', lineHeight: 1.45 }}>{m.desc}</div>
                <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-subtle)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{meta}</div>
              </button>
            );
          })}
        </div>
      )}

      {view !== 'menu' && view !== 'create' && (
        <div style={panel}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', flex: 1 }}>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, flex: 1, minWidth: 220, maxWidth: 360 }}>
                Pencarian
                <input style={inputStyle} placeholder="Cari No PO / perihal / supplier / barang..." value={draftQuery} onChange={(e) => setDraftQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setQuery(draftQuery); void loadRows({ q: draftQuery }); } }} />
              </label>
              <button style={buttonGhost} onClick={() => { setQuery(draftQuery); void loadRows({ q: draftQuery }); }} disabled={busyAny} type="button">Cari</button>
              <button style={buttonGhost} onClick={() => { setDraftQuery(''); setQuery(''); void loadRows({ q: '' }); }} disabled={busyAny} type="button">Reset</button>
              {view === 'history' && (
                <button style={buttonGhost} onClick={() => { setHistoryFilterDraft(historyFilter); setFilterModalOpen(true); }} disabled={busyAny} type="button">Filter</button>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {view === 'history' && (
                <>
                  <button style={buttonGhost} onClick={exportRowsCsv} type="button">Export CSV</button>
                  <button style={buttonGhost} onClick={exportRowsXlsx} type="button">Export Excel (.xlsx)</button>
                  <ExportGsheetButton
                    entity={entity}
                    report="procurement_history"
                    filters={{ status: historyFilter === 'ALL_HISTORY' ? '' : historyFilter, q: query }}
                    style={buttonGhost}
                    onToast={pushToast}
                  />
                  <button style={buttonGhost} onClick={printRows} type="button">Cetak / PDF</button>
                </>
              )}
              {canCreate && <button style={buttonPrimary(color)} onClick={() => openView('create')} disabled={busyAny} type="button">+ Ajukan PO</button>}
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            {activeFilterChips.map((c) => <span key={c} style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', borderRadius: 999, padding: '4px 10px' }}>{c}</span>)}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 12 }}>
            {[
              { label: 'Jumlah Dokumen', value: fmtNum(kpis.count), accent: color },
              { label: 'Total Qty', value: fmtNum(kpis.totalQty), accent: 'var(--text-main)' },
              { label: 'Total Nilai', value: fmtRupiah(kpis.totalNilai), accent: 'var(--success)' },
              { label: view === 'history' ? 'Selesai' : 'Pending', value: fmtNum(view === 'history' ? kpis.done : kpis.pending), accent: view === 'history' ? 'var(--success)' : '#D97706' },
            ].map((k) => (
              <div key={k.label} style={{ border: '1px solid var(--border-subtle)', borderRadius: 10, padding: '10px 12px', background: 'var(--surface-muted)' }}>
                <div style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600 }}>{k.label}</div>
                <div style={{ marginTop: 4, fontSize: 18, fontWeight: 800, color: k.accent, fontVariantNumeric: 'tabular-nums' }}>{k.value}</div>
              </div>
            ))}
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={th}>Tanggal</th>
                  <th style={th}>No PO</th>
                  <th style={th}>Perihal</th>
                  <th style={th}>Supplier/Vendor</th>
                  <th style={{ ...th, textAlign: 'right' }}>Qty</th>
                  <th style={{ ...th, textAlign: 'right' }}>Nilai</th>
                  <th style={th}>Status</th>
                  <th style={th}>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {paged.length === 0 ? (
                  <tr><td style={td} colSpan={8}><span style={{ color: 'var(--text-subtle)' }}>{loading ? 'Memuat data...' : 'Belum ada data untuk filter ini.'}</span></td></tr>
                ) : paged.map((r) => {
                  const itemCount = toNum(r.itemCount ?? r.items?.length ?? 1);
                  const rowQty = toNum(r.totalQty ?? r.qtyOrder);
                  return (
                    <tr key={r.id}>
                      <td style={td}>{r.tanggalPengajuan}</td>
                      <td style={{ ...td, fontWeight: 600, color: 'var(--text-main)' }}>
                        <div>{r.noPoSupplier}</div>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4 }}>
                          <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-subtle)' }}>{r.jenisDokumen === 'DENGAN_KESEPAKATAN' ? 'SK' : 'PR'}</span>
                          {itemCount > 1 && <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', borderRadius: 999, padding: '1px 7px' }}>{itemCount} item</span>}
                        </div>
                      </td>
                      <td style={{ ...td, whiteSpace: 'normal', minWidth: 180 }}>{r.perihal || '-'}</td>
                      <td style={td}>{r.supplier || '-'}</td>
                      <td style={numTd}>{fmtNum(rowQty)}</td>
                      <td style={numTd}>{fmtRupiah(toNum(r.totalNilai))}</td>
                      <td style={td}><StatusPill status={r.status} /></td>
                      <td style={td}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button type="button" className="wms-btn" style={{ minHeight: 32, padding: '6px 10px' }} onClick={() => openDetail(r)}>Detail / Review</button>
                          {view === 'approval' && manager && (
                            <>
                              <button type="button" className="wms-btn" style={{ minHeight: 32, padding: '6px 10px', borderColor: 'var(--success)', color: 'var(--success)', background: '#f0fdf4' }} disabled={busyAny} onClick={() => { openDetail(r); }}>Approve</button>
                              <button type="button" className="wms-btn" style={{ minHeight: 32, padding: '6px 10px', borderColor: '#D97706', color: '#D97706', background: 'var(--warning-soft)' }} disabled={busyAny} onClick={() => { openDetail(r); }}>Reject</button>
                              <button type="button" className="wms-btn wms-btn-danger" style={{ minHeight: 32, padding: '6px 10px' }} disabled={busyAny} onClick={() => { openDetail(r); }}>Cancel</button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <TablePagination total={filteredRows.length} page={page} pageSize={LIST_PAGE_SIZE} onPageChange={setPage} />
        </div>
      )}
      {view === 'create' && (
        <div style={panel}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12 }}>
            <div>
              <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-main)' }}>Form Pengajuan PR / PO</div>
              <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 4 }}>Buat pengajuan order/pembelian multi-item. Status awal: PENDING_APPROVAL.</div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {canCreate && <button type="button" style={buttonGhost} onClick={() => setImportOpen(true)} disabled={busyAny}>Import PO (CSV/XLSX)</button>}
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10, marginBottom: 14 }}>
            {([
              { jenis: 'TANPA_KESEPAKATAN' as const, title: 'Tanpa Kesepakatan', sub: 'Pengajuan Internal / PR', desc: 'Dokumen pengajuan order standar internal.' },
              { jenis: 'DENGAN_KESEPAKATAN' as const, title: 'Dengan Kesepakatan', sub: 'Kontrak Vendor / SPK', desc: 'Surat kesepakatan kerja sama produksi/pengadaan.' },
            ]).map((opt) => {
              const active = form.jenisDokumen === opt.jenis;
              return (
                <button
                  key={opt.jenis}
                  type="button"
                  onClick={() => chooseJenisDokumen(opt.jenis)}
                  style={{ textAlign: 'left', padding: '12px 14px', borderRadius: 12, border: `1px solid ${active ? color : 'var(--border-strong)'}`, background: active ? 'var(--brand-soft)' : 'var(--surface)', cursor: 'pointer', display: 'grid', gap: 4 }}
                >
                  <span style={{ fontSize: 13, fontWeight: 800, color: active ? color : 'var(--text-main)' }}>{opt.title}</span>
                  <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)' }}>{opt.sub}</span>
                  <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{opt.desc}</span>
                </button>
              );
            })}
          </div>

          <form id="proc-form" onSubmit={submitProc} style={{ display: 'grid', gap: 14 }}>
            <div style={formGrid}>
              <Field label="Tanggal"><input style={inputStyle} type="date" value={form.tanggalPengajuan} onChange={(e) => setForm({ ...form, tanggalPengajuan: e.target.value })} /></Field>
              <Field label="Perihal"><input style={inputStyle} value={form.perihal} onChange={(e) => setForm({ ...form, perihal: e.target.value })} placeholder="Contoh: Restock bahan kemasan" /></Field>
              <Field label="Pihak Pertama (Nama)"><input style={inputStyle} value={form.pihakPertamaNama} onChange={(e) => setForm({ ...form, pihakPertamaNama: e.target.value })} placeholder="Nama perwakilan pihak pertama" /></Field>
              <Field label="Pihak Pertama (Jabatan)"><input style={inputStyle} value={form.pihakPertamaJabatan} onChange={(e) => setForm({ ...form, pihakPertamaJabatan: e.target.value })} placeholder="Contoh: Manager Operasional" /></Field>
              <Field label="Pihak Kedua (Nama)"><input style={inputStyle} value={form.pihakKeduaNama} onChange={(e) => setForm({ ...form, pihakKeduaNama: e.target.value })} placeholder={form.jenisDokumen === 'TANPA_KESEPAKATAN' ? '-' : 'Nama perwakilan pihak kedua'} disabled={form.jenisDokumen === 'TANPA_KESEPAKATAN'} /></Field>
              <Field label="Pihak Kedua (Jabatan)"><input style={inputStyle} value={form.pihakKeduaJabatan} onChange={(e) => setForm({ ...form, pihakKeduaJabatan: e.target.value })} placeholder={form.jenisDokumen === 'TANPA_KESEPAKATAN' ? '-' : 'Contoh: Owner / Manager'} disabled={form.jenisDokumen === 'TANPA_KESEPAKATAN'} /></Field>
              <Field label="Supplier / Vendor">
                <div style={{ display: 'flex', gap: 6, alignItems: 'stretch' }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <SearchableSelect
                      value={form.supplier}
                      onChange={(v) => onSelectSupplier(v, null)}
                      onSelectOption={(opt) => onSelectSupplier(opt?.value ?? form.supplier, opt)}
                      options={supplierOptions}
                      placeholder="Pilih / ketik supplier..."
                      emptyText="Belum ada supplier. Klik + untuk menambah."
                    />
                  </div>
                  <button type="button" className="wms-btn" onClick={() => setSupplierModalOpen(true)} title="Kelola Supplier" style={{ minHeight: 42, padding: '6px 12px' }}>+</button>
                </div>
              </Field>
              <Field label="No Dokumen (Opsional - otomatis jika kosong)"><input style={inputStyle} value={form.noPoSupplier} onChange={(e) => setForm({ ...form, noPoSupplier: e.target.value })} placeholder="Kosongkan untuk auto nomor PR/SK" /></Field>
              <Field label="Estimasi Tiba"><input style={inputStyle} type="date" value={form.estimasiTiba} onChange={(e) => setForm({ ...form, estimasiTiba: e.target.value })} /></Field>
              <Field label="Catatan"><input style={inputStyle} value={form.catatan} onChange={(e) => setForm({ ...form, catatan: e.target.value })} placeholder="Catatan tambahan (opsional)" /></Field>
            </div>

            <div style={{ border: '1px solid var(--border-subtle)', borderRadius: 12, padding: 12, background: 'var(--surface-muted)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>Rincian Item</div>
                  <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>Tambahkan satu atau lebih SKU dalam 1 dokumen. Harga satuan terisi otomatis dari HPP/FIFO dan tetap bisa diedit.</div>
                </div>
              </div>
              <div className="proc-items-scroll">
                <table style={{ ...tableStyle, minWidth: 760 }}>
                  <thead><tr><th style={th}>SKU</th><th style={th}>Nama Barang</th><th style={{ ...th, textAlign: 'right' }}>Qty</th><th style={{ ...th, textAlign: 'right' }}>Harga Satuan</th><th style={{ ...th, textAlign: 'right' }}>Subtotal</th><th style={th}>×</th></tr></thead>
                  <tbody>
                    {form.items.map((it) => {
                      const subtotal = Math.max(0, toNum(it.qtyOrder)) * Math.max(0, toNum(it.hargaSatuan));
                      return (
                        <tr key={it.key}>
                          <td style={{ ...td, minWidth: 240 }} className="proc-sku-select"><SearchableSelect value={it.kodeBarang} onChange={(v) => onSelectSku(it.key, v)} options={skuOptions} placeholder="Cari kode / nama barang..." /></td>
                          <td style={{ ...td, whiteSpace: 'normal', minWidth: 160 }}>{it.namaBarang || '-'}</td>
                          <td style={{ ...td, minWidth: 110 }}><input style={inputStyle} type="number" step="any" min={0} value={it.qtyOrder} onChange={(e) => setLine(it.key, { qtyOrder: e.target.value })} placeholder="0" /></td>
                          <td style={{ ...td, minWidth: 150 }}><input style={inputStyle} type="number" step="any" min={0} value={it.hargaSatuan} onChange={(e) => setLine(it.key, { hargaSatuan: e.target.value })} placeholder="0" /></td>
                          <td style={numTd}>{fmtRupiah(subtotal)}</td>
                          <td style={td}><button type="button" className="wms-btn" style={{ minHeight: 32, padding: '6px 10px' }} onClick={() => removeLine(it.key)} disabled={form.items.length <= 1}>×</button></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <button type="button" className="wms-btn" style={{ marginTop: 10, minHeight: 34, padding: '6px 10px' }} onClick={addLine}>+ Tambah Item</button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
              {[
                { label: 'TOTAL QTY', value: `${fmtNum(totalQtyPreview)} unit`, accent: 'var(--text-main)', hint: `${form.items.length} SKU` },
                { label: 'TOTAL HARGA', value: fmtRupiah(totalNilaiPreview), accent: 'var(--success)', hint: 'Akumulasi item' },
                { label: 'DP (%)', value: `${fmtNum(persenDpPreview)}%`, accent: 'var(--text-main)', hint: fmtRupiah(nominalDpPreview) },
                { label: 'JATUH TEMPO', value: tanggalJatuhTempoPreview, accent: 'var(--text-main)', hint: `${lamaPengerjaanPreview} hari` },
              ].map((k) => (
                <div key={k.label} style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
                  <div style={{ fontSize: 10.5, color: 'var(--text-subtle)', fontWeight: 700, letterSpacing: '0.04em' }}>{k.label}</div>
                  <div style={{ marginTop: 4, fontSize: 16, fontWeight: 800, color: k.accent, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{k.value}</div>
                  <div style={{ marginTop: 2, fontSize: 10.5, color: 'var(--text-subtle)', fontWeight: 600 }}>{k.hint}</div>
                </div>
              ))}
            </div>

            {form.jenisDokumen === 'DENGAN_KESEPAKATAN' && (
              <div style={{ paddingTop: 14, borderTop: '1px solid var(--border-subtle)' }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)', marginBottom: 10 }}>Detail Kesepakatan (SK)</div>
                <div style={formGrid}>
                  <Field label="Persen DP (%)"><input style={inputStyle} type="number" step="any" min={0} max={100} value={form.persenDp} onChange={(e) => setForm({ ...form, persenDp: e.target.value })} placeholder="50" /></Field>
                  <Field label="Durasi (Hari)"><input style={inputStyle} type="number" step="1" min={0} value={form.lamaPengerjaanHari} onChange={(e) => setForm({ ...form, lamaPengerjaanHari: e.target.value })} placeholder="21" /></Field>
                  <Field label="Nominal DP (Preview)"><input style={{ ...inputStyle, background: 'var(--surface-muted)' }} value={fmtRupiah(nominalDpPreview)} readOnly /></Field>
                  <Field label="Tanggal Jatuh Tempo (Preview)"><input style={{ ...inputStyle, background: 'var(--surface-muted)' }} value={tanggalJatuhTempoPreview} readOnly /></Field>
                  <Field label="Potongan Denda Keterlambatan / Unit (Rp)"><input style={inputStyle} type="number" step="any" min={0} value={form.dendaPerUnit} onChange={(e) => setForm({ ...form, dendaPerUnit: e.target.value })} placeholder="Contoh: 5000" /></Field>
                  <div style={{ gridColumn: '1 / -1' }}><Field label="Klausul / Catatan Kesepakatan Tambahan"><textarea style={{ ...inputStyle, minHeight: 80, height: 'auto', resize: 'vertical' }} value={form.catatanKesepakatan} onChange={(e) => setForm({ ...form, catatanKesepakatan: e.target.value })} placeholder="Opsional" /></Field></div>
                </div>
              </div>
            )}

            <div style={{ paddingTop: 14, borderTop: '1px solid var(--border-subtle)', display: 'grid', gap: 10 }}>
              <div>
                <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>Tanda Tangan Digital (Opsional)</div>
                <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 2 }}>Pilih gambar canvas, upload PNG/JPG, atau kosongkan. Nama di bawah TTD terisi otomatis.</div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
                <SignatureField
                  label="Tanda Tangan Pihak Pertama"
                  value={form.ttdPihakPertama}
                  onChange={(v) => setForm((p) => ({ ...p, ttdPihakPertama: v }))}
                  nameLine={form.pihakPertamaNama || user.namaLengkap}
                  roleLine={form.pihakPertamaJabatan || 'Pihak Pertama'}
                />
                <SignatureField
                  label="Tanda Tangan Pihak Kedua"
                  value={form.ttdPihakKedua}
                  onChange={(v) => setForm((p) => ({ ...p, ttdPihakKedua: v }))}
                  nameLine={form.jenisDokumen === 'DENGAN_KESEPAKATAN' ? (form.pihakKeduaNama || '-') : 'Menunggu approval'}
                  roleLine={form.jenisDokumen === 'DENGAN_KESEPAKATAN' ? (form.pihakKeduaJabatan || 'Pihak Kedua') : 'Nama approver terisi setelah approve'}
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', flexWrap: 'wrap', paddingTop: 8, borderTop: '1px solid var(--border-subtle)' }}>
              <button type="button" style={buttonGhost} onClick={() => setView('menu')} disabled={busy}>Batal</button>
              <button type="submit" style={buttonPrimary(color)} disabled={busy || !canCreate}>{busy ? 'Menyimpan...' : 'Simpan PO'}</button>
            </div>
          </form>
        </div>
      )}
      <DialogModal
        open={!!detail}
        title="Detail Pengajuan Order"
        description={detail ? `${detail.noPoSupplier} — ${detail.perihal || 'Tanpa perihal'}` : undefined}
        cancelLabel="Tutup"
        onClose={() => { if (!busy && !detailActionBusy && !savingLink) { setDetail(null); setRejectReason(''); } }}
        maxWidth={920}
      >
        {detail && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
              <Info label="Tanggal" value={detail.tanggalPengajuan} />
              <Info label="No PO" value={detail.noPoSupplier} />
              <Info label="Entitas" value={entityLegalName} />
              <Info label="Supplier/Vendor" value={detail.supplier || '-'} />
              <Info label="Status" value={<StatusPill status={detail.status} />} />
              <Info label="Perihal" value={detail.perihal || '-'} />
              <Info label="Jenis Dokumen" value={detail.jenisDokumen === 'DENGAN_KESEPAKATAN' ? 'Dengan Kesepakatan' : 'Tanpa Kesepakatan'} />
              <Info label="Estimasi Tiba" value={detail.estimasiTiba || '-'} />
              <Info label="Approved By" value={detail.approvedBy || '-'} />
            </div>

            <div style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 12, background: 'var(--surface)' }}>
              <table style={{ ...tableStyle, minWidth: 620 }}>
                <thead><tr><th style={th}>SKU</th><th style={th}>Nama Barang</th><th style={{ ...th, textAlign: 'right' }}>Qty Order</th><th style={{ ...th, textAlign: 'right' }}>Harga Satuan</th><th style={{ ...th, textAlign: 'right' }}>Total Nilai</th><th style={{ ...th, textAlign: 'right' }}>Realisasi</th></tr></thead>
                <tbody>
                  {detailPaged.map((it, idx) => (
                    <tr key={`${it.id}-${idx}`}>
                      <td style={{ ...td, fontWeight: 600 }}>{it.kodeBarang}</td>
                      <td style={{ ...td, whiteSpace: 'normal' }}>{it.namaBarang || '-'}</td>
                      <td style={numTd}>{fmtNum(toNum(it.qtyOrder))}</td>
                      <td style={numTd}>{fmtRupiah(toNum(it.hargaSatuan))}</td>
                      <td style={{ ...numTd, fontWeight: 700 }}>{fmtRupiah(toNum(it.totalNilai))}</td>
                      <td style={numTd}>{fmtNum(toNum(it.qtyTerealisasi))}</td>
                    </tr>
                  ))}
                  {detailItems.length === 0 && <tr><td style={td} colSpan={6}>Tidak ada item.</td></tr>}
                </tbody>
              </table>
            </div>
            {detailItems.length > DETAIL_PAGE_SIZE && <TablePagination total={detailItems.length} page={detailPage} pageSize={DETAIL_PAGE_SIZE} onPageChange={setDetailPage} />}

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
              <Info label="Total Qty" value={`${fmtNum(detailTotalQty)} unit`} />
              <Info label="Total Harga" value={fmtRupiah(detailTotalNilai)} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
              <Info label="Pihak Pertama" value={`${detail.pihakPertamaNama || '-'}${detail.pihakPertamaJabatan ? ` (${detail.pihakPertamaJabatan})` : ''}`} />
              <Info label="Pihak Kedua" value={`${detail.pihakKeduaNama || '-'}${detail.pihakKeduaJabatan ? ` (${detail.pihakKeduaJabatan})` : ''}`} />
              <Info label="DP (%) & Nominal" value={`${fmtNum(Number(detail.persenDp ?? (detailTotalNilai > 0 ? (toNum(detail.dpNominal) / detailTotalNilai) * 100 : 0)))}% / ${fmtRupiah(toNum(detail.dpNominal))}`} />
              <Info label="Durasi & Jatuh Tempo" value={`${detail.lamaPengerjaanHari ?? 0} hari / ${detail.tanggalJatuhTempo || '-'}`} />
              <Info label="Catatan" value={detail.catatan || '-'} />
              <Info label="Approved At" value={detail.approvedAt ? new Date(detail.approvedAt).toLocaleString('id-ID') : '-'} />
              <Info label="Alasan Tolak / Batal" value={detail.alasanTolak || '-'} accent={detail.alasanTolak ? 'var(--danger)' : undefined} />
            </div>

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, display: 'grid', gap: 10 }}>
              <div style={{ fontSize: 12, color: 'var(--text-subtle)', fontWeight: 700 }}>Tanda Tangan Digital (Pihak Pertama & Pihak Kedua)</div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
                <SignatureField
                  label="Tanda Tangan Pihak Pertama"
                  value={detailTtdPihakPertama}
                  onChange={setDetailTtdPihakPertama}
                  nameLine={detail.pihakPertamaNama || user.namaLengkap}
                  roleLine={detail.pihakPertamaJabatan || 'Pihak Pertama'}
                  disabled={savingTtd || busy}
                />
                <SignatureField
                  label="Tanda Tangan Pihak Kedua"
                  value={detailTtdPihakKedua}
                  onChange={setDetailTtdPihakKedua}
                  nameLine={detail.jenisDokumen === 'DENGAN_KESEPAKATAN' ? (detail.pihakKeduaNama || '-') : (detail.approvedBy || '-')}
                  roleLine={detail.jenisDokumen === 'DENGAN_KESEPAKATAN' ? (detail.pihakKeduaJabatan || 'Pihak Kedua') : 'Approver (PR Internal)'}
                  disabled={savingTtd || busy}
                />
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="wms-btn" style={{ minHeight: 36, padding: '8px 12px' }} disabled={savingTtd || busy} onClick={() => void saveSignatures()}>
                  {savingTtd ? 'Menyimpan...' : 'Simpan Tanda Tangan'}
                </button>
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, display: 'grid', gap: 10 }}>
              <div style={{ fontSize: 12, color: 'var(--text-subtle)', fontWeight: 700 }}>Cetak PDF Resmi (Opsi A - Browser Print)</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <button type="button" className="wms-btn" style={{ minHeight: 36, padding: '8px 12px' }} onClick={() => window.open(`/procurement/print/${entity.toLowerCase()}/${detail.id}?mode=lengkap`, '_blank', 'noopener,noreferrer')}>PDF Lengkap</button>
                <button type="button" className="wms-btn" style={{ minHeight: 36, padding: '8px 12px' }} onClick={() => window.open(`/procurement/print/${entity.toLowerCase()}/${detail.id}?mode=tanpa-harga`, '_blank', 'noopener,noreferrer')}>PDF Tanpa Harga</button>
                <span style={{ fontSize: 11, color: 'var(--text-subtle)', flex: '1 1 220px', lineHeight: 1.45 }}>
                  Simpan sebagai PDF &rarr; unggah ke Google Drive &rarr; tempel link Drive di bawah. Jangan bagikan URL halaman cetak (butuh login).
                </span>
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, display: 'grid', gap: 10 }}>
              <div style={{ fontSize: 12, color: 'var(--text-subtle)', fontWeight: 700 }}>Link PDF Google Drive (Manual)</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label style={{ ...lbl, flex: 1, minWidth: 240 }}>
                  <span>Tempel link Google Drive (setelah upload manual)</span>
                  <input style={inputStyle} value={linkDriveInput} onChange={(e) => setLinkDriveInput(e.target.value)} placeholder="https://drive.google.com/..." />
                </label>
                <button type="button" className="wms-btn" style={{ minHeight: 38, padding: '8px 12px' }} disabled={savingLink || busy} onClick={() => void saveDriveLink()}>{savingLink ? 'Menyimpan...' : 'Simpan Link'}</button>
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, display: 'grid', gap: 10 }}>
              <div style={{ fontSize: 12, color: 'var(--text-subtle)', fontWeight: 700 }}>Kirim via WhatsApp</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label style={{ ...lbl, width: 260 }}>
                  <span>No. WA Supplier (opsional)</span>
                  <input style={inputStyle} value={waPhone} onChange={(e) => setWaPhone(e.target.value)} placeholder="Contoh: 628123456789" />
                </label>
                <button type="button" className="wms-btn" style={{ minHeight: 38, padding: '8px 12px', borderColor: 'var(--success)', color: 'var(--success)', background: '#f0fdf4' }} onClick={() => void openWhatsApp()}>Kirim WhatsApp</button>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>Pesan WA berisi ringkasan dokumen (jumlah item & total qty) dan link PDF Google Drive (jika sudah diisi).</div>
            </div>

            {manager && (
              <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 12, display: 'grid', gap: 10 }}>
                <div style={{ fontSize: 12, color: 'var(--text-subtle)', fontWeight: 700 }}>Aksi Supervisor (SPV/SUPERVISOR/HOD/SUPER_ADMIN)</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="wms-btn" style={{ minHeight: 36, padding: '8px 12px', borderColor: 'var(--success)', color: 'var(--success)', background: '#f0fdf4' }} disabled={busy || !!detailActionBusy || detail.status !== 'PENDING_APPROVAL'} onClick={() => void runDetailAction('approve')}>{detailActionBusy === 'approve' ? 'Memproses...' : 'Setujui (Approve)'}</button>
                  <button type="button" className="wms-btn" style={{ minHeight: 36, padding: '8px 12px', borderColor: '#D97706', color: '#D97706', background: 'var(--warning-soft)' }} disabled={busy || !!detailActionBusy || detail.status !== 'PENDING_APPROVAL'} onClick={() => void runDetailAction('reject')}>{detailActionBusy === 'reject' ? 'Memproses...' : 'Tolak (Reject)'}</button>
                  <button type="button" className="wms-btn wms-btn-danger" style={{ minHeight: 36, padding: '8px 12px' }} disabled={busy || !!detailActionBusy || detail.status === 'CANCELLED' || detail.status === 'COMPLETED'} onClick={() => void runDetailAction('cancel')}>{detailActionBusy === 'cancel' ? 'Memproses...' : 'Batalkan PO'}</button>
                </div>
                <label style={lbl}>
                  <span>Alasan Tolak / Pembatalan (wajib jika Reject atau Batalkan PO)</span>
                  <textarea value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} rows={3} style={{ ...inputStyle, minHeight: 72, height: 'auto', resize: 'vertical' }} placeholder="Tuliskan alasan penolakan / pembatalan..." />
                </label>
              </div>
            )}
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={supplierModalOpen}
        title="Master Supplier"
        description="Kelola data supplier/vendor yang dipakai pada pengajuan order."
        cancelLabel="Tutup"
        onClose={() => { if (!supplierBusy) setSupplierModalOpen(false); }}
        maxWidth={860}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between' }}>
            <label style={{ ...lbl, flex: 1, minWidth: 220 }}>
              <span>Cari supplier</span>
              <input style={inputStyle} value={supplierQuery} onChange={(e) => setSupplierQuery(e.target.value)} placeholder="Kode / nama / PIC / telepon..." />
            </label>
            <button type="button" className="wms-btn wms-btn-primary" style={{ minHeight: 38, padding: '8px 12px' }} onClick={() => openSupplierForm()} disabled={supplierBusy}>+ Tambah Supplier</button>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ ...tableStyle, minWidth: 720 }}>
              <thead><tr><th style={th}>Kode</th><th style={th}>Nama Supplier</th><th style={th}>PIC</th><th style={th}>Jabatan / Usaha</th><th style={th}>Telepon</th><th style={th}>Aksi</th></tr></thead>
              <tbody>
                {filteredSuppliers.length === 0 ? (
                  <tr><td style={td} colSpan={6}><span style={{ color: 'var(--text-subtle)' }}>Belum ada supplier.</span></td></tr>
                ) : filteredSuppliers.map((s) => (
                  <tr key={s.id}>
                    <td style={{ ...td, fontWeight: 600 }}>{s.kodeSupplier}</td>
                    <td style={td}>{s.namaSupplier}</td>
                    <td style={td}>{s.picVendor || '-'}</td>
                    <td style={td}>{s.jabatanAtauUsaha || '-'}</td>
                    <td style={td}>{s.noTelp || '-'}</td>
                    <td style={td}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button type="button" className="wms-btn" style={{ minHeight: 30, padding: '5px 8px', fontSize: 11 }} onClick={() => openSupplierForm(s)} disabled={supplierBusy}>Edit</button>
                        <button type="button" className="wms-btn wms-btn-danger" style={{ minHeight: 30, padding: '5px 8px', fontSize: 11 }} onClick={() => void deleteSupplier(s)} disabled={supplierBusy}>Hapus</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </DialogModal>

      <DialogModal
        open={supplierFormOpen}
        title={supplierEditingId ? 'Edit Supplier' : 'Tambah Supplier'}
        description="Data supplier dipakai untuk mengisi PIC dan jabatan pihak kedua pada dokumen Dengan Kesepakatan."
        confirmLabel={supplierBusy ? 'Menyimpan...' : 'Simpan Supplier'}
        cancelLabel="Batal"
        onClose={() => { if (!supplierBusy) setSupplierFormOpen(false); }}
        onConfirm={() => void saveSupplier()}
        busy={supplierBusy}
        maxWidth={640}
      >
        <div style={formGrid}>
          <Field label="Kode Supplier (opsional)"><input style={inputStyle} value={supplierForm.kodeSupplier} onChange={(e) => setSupplierForm({ ...supplierForm, kodeSupplier: e.target.value })} placeholder="Otomatis jika kosong" /></Field>
          <Field label="Nama Supplier (wajib)"><input style={inputStyle} value={supplierForm.namaSupplier} onChange={(e) => setSupplierForm({ ...supplierForm, namaSupplier: e.target.value })} placeholder="Contoh: PT Sumber Kemasan" /></Field>
          <Field label="PIC Vendor"><input style={inputStyle} value={supplierForm.picVendor} onChange={(e) => setSupplierForm({ ...supplierForm, picVendor: e.target.value })} /></Field>
          <Field label="Jabatan / Nama Usaha"><input style={inputStyle} value={supplierForm.jabatanAtauUsaha} onChange={(e) => setSupplierForm({ ...supplierForm, jabatanAtauUsaha: e.target.value })} /></Field>
          <Field label="No. Telepon"><input style={inputStyle} value={supplierForm.noTelp} onChange={(e) => setSupplierForm({ ...supplierForm, noTelp: e.target.value })} /></Field>
          <Field label="Alamat"><input style={inputStyle} value={supplierForm.alamat} onChange={(e) => setSupplierForm({ ...supplierForm, alamat: e.target.value })} /></Field>
          <div style={{ gridColumn: '1 / -1' }}><Field label="Catatan"><textarea style={{ ...inputStyle, minHeight: 64, height: 'auto', resize: 'vertical' }} value={supplierForm.catatan} onChange={(e) => setSupplierForm({ ...supplierForm, catatan: e.target.value })} /></Field></div>
        </div>
      </DialogModal>

      <DialogModal
        open={filterModalOpen}
        title="Filter Riwayat Pengajuan"
        description="Pilih status arsip yang ingin ditampilkan."
        cancelLabel="Tutup"
        confirmLabel="Terapkan"
        onClose={() => setFilterModalOpen(false)}
        onConfirm={() => { setHistoryFilter(historyFilterDraft); setFilterModalOpen(false); setPage(1); }}
        maxWidth={520}
      >
        <label style={lbl}>
          <span>Status</span>
          <select style={inputStyle} value={historyFilterDraft} onChange={(e) => setHistoryFilterDraft(e.target.value as any)}>
            <option value="ALL_HISTORY">Arsip (COMPLETED / REJECTED / CANCELLED)</option>
            <option value="COMPLETED">COMPLETED</option>
            <option value="REJECTED">REJECTED</option>
            <option value="CANCELLED">CANCELLED</option>
            <option value="ALL">Tampilkan Semua Status</option>
          </select>
        </label>
      </DialogModal>

      <ImportModal
        open={importOpen}
        title="Import Pengajuan Order (PO)"
        description="Satu group_key = satu dokumen PO (header + multi-item). Status hasil import: PENDING_APPROVAL."
        templateName="template_import_po"
        templateHeaders={['group_key', 'tanggal', 'supplier', 'kode_barang', 'qty', 'harga_satuan', 'catatan']}
        templateRows={[['PO-001', todayWitaIso(), 'Supplier A', 'SKU-001', 10, 5000, 'Contoh']]}
        onClose={() => setImportOpen(false)}
        onImport={async (rowsToImport: TabularRow[]) => {
          const json = await postJson(`/api/warehouse/${entity.toLowerCase()}/procurement/import`, 'POST', { rows: rowsToImport });
          const s = json.summary ?? {};
          pushToast(s.failedGroups > 0 ? 'warning' : 'success', `Import PO: ${s.docs || 0} dokumen, ${s.items || 0} item, ${s.failedGroups || 0} grup gagal.`);
          await refreshAll();
          return {
            success: Number(s.docs) || 0,
            failed: Number(s.failedGroups) || 0,
            errors: Array.isArray(json.errors) ? json.errors.map((e: any) => `${e.group || `Baris ${e.row}`}: ${e.error}`) : [],
          };
        }}
      />
    </section>
  );
}

function Info({ label, value, accent }: { label: string; value: React.ReactNode; accent?: string }) {
  return (
    <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
      <div style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 13, color: accent || 'var(--text-main)', fontWeight: 700, whiteSpace: 'pre-wrap' }}>{value}</div>
    </div>
  );
}

const PROC_CSS = `
.proc-items-scroll { overflow: visible; }
@media (max-width: 900px) {
  .proc-items-scroll { overflow-x: auto; }
}
.proc-sku-select [role="listbox"] {
  min-width: 360px !important;
  width: max-content !important;
  max-width: min(480px, 85vw) !important;
}
.proc-sku-select [role="option"] {
  padding: 8px 12px !important;
}
.proc-sku-select [role="option"] > div:first-child {
  white-space: normal !important;
  word-break: break-word;
  overflow: visible !important;
  text-overflow: clip !important;
  line-height: 1.35;
}
`;
const lbl: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 };
const numTd: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };