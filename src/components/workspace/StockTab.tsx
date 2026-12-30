'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import DialogModal from '@/components/ui/DialogModal';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import { downloadCsv, parseTabularFile } from '@/lib/import-export';
import ExportGsheetButton from '@/components/ui/ExportGsheetButton';
import { normalizeNumber } from '@/lib/normalize';
import ImportModal from './ImportModal';
import HppImportModal from './HppImportModal';
import MasterProdukPanel from './MasterProdukPanel';
import { ProjectionPlanningPanel, RopPlanningPanel } from './PlanningTab';
import type { LedgerPayload, PlanningPayload, ProjectionPayload, StockItem, WorkspaceSummary, WorkspaceUser, WarehouseEntity } from './types';
import type { TabularRow } from '@/lib/import-export';
import type { ImportResult } from './ImportModal';
import { StatusPill, buttonGhost, inputStyle, kpiGrid, panel, tableStyle, td, th } from './shared';

type ToastTone = 'success' | 'error' | 'info' | 'warning';
type Summary = WorkspaceSummary;
type HubView = 'menu' | 'overview' | 'rop' | 'projection' | 'ledger' | 'master';

function canManage(role: string) {
  return ['SPV', 'SUPERVISOR', 'HOD'].includes(String(role || '').toUpperCase());
}

function fmtNum(n: number) {
  if (!Number.isFinite(n)) return '0';
  const abs = Math.abs(n);
  const fixed = abs % 1 === 0 ? String(n) : n.toFixed(3).replace(/\.?0+$/, '');
  return fixed;
}

function fmtInt(n: number) {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}

function fmtRupiah(n: number) {
  if (!Number.isFinite(n)) return 'Rp 0';
  return `Rp ${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
}

const MENU: Array<{ key: Exclude<HubView, 'menu'>; label: string; desc: string; icon: IconName }> = [
  { key: 'overview', label: 'Ringkasan & Sisa Stok', desc: 'KPI stok, filter periode, tabel SKU, import/export, dan edit min/HPP.', icon: 'boxes' },
  { key: 'master', label: 'Master Produk', desc: 'Lihat, tambah, edit, dan nonaktifkan/hapus master barang (SKU).', icon: 'boxes' },
  { key: 'rop', label: 'ROP & ROQ (Reorder)', desc: 'Hitung reorder point/qty, override lead time, dan export ROP/ROQ.', icon: 'reorder' },
  { key: 'projection', label: 'Proyeksi Stock', desc: 'Proyeksi kebutuhan per periode, stock available (%), import & export.', icon: 'projection' },
  { key: 'ledger', label: 'Kartu Stok / Ledger', desc: 'Pilih SKU untuk buka kartu stok, mutasi, dan valuasi FIFO.', icon: 'ledger' },
];

const VIEW_TITLE: Record<Exclude<HubView, 'menu'>, string> = {
  overview: 'Ringkasan & Sisa Stok',
  master: 'Master Produk',
  rop: 'ROP & ROQ (Reorder)',
  projection: 'Proyeksi Stock',
  ledger: 'Kartu Stok / Ledger',
};

type IconName = 'boxes' | 'reorder' | 'projection' | 'ledger';

function HubIcon({ name, size = 20 }: { name: IconName; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (name) {
    case 'boxes':
      return <svg {...common}><path d="M3 7.5 12 3l9 4.5-9 4.5-9-4.5Z" /><path d="M3 7.5V16.5L12 21l9-4.5V7.5" /><path d="M12 12v9" /></svg>;
    case 'reorder':
      return <svg {...common}><path d="M4 4v5h.582m14.356 2A8.001 8.001 0 0 0 4.582 9" /><path d="M20 20v-5h-.581m-14.357-2a8.003 8.003 0 0 0 15.357 2" /></svg>;
    case 'projection':
      return <svg {...common}><path d="M3 3v18h18" /><path d="m7 14 3-3 3 3 5-7" /><path d="M14 7h4v4" /></svg>;
    case 'ledger':
      return <svg {...common}><path d="M7 3h8l4 4v14H7z" /><path d="M15 3v4h4" /><path d="M10 12h6M10 16h6" /></svg>;
  }
}

function iconBox(color: string): React.CSSProperties {
  return { width: 38, height: 38, borderRadius: 10, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: `${color}14`, color, border: `1px solid ${color}2A` };
}

export default function StockTab({
  color,
  summary,
  stock,
  entity,
  user,
  fromDate,
  toDate,
  onFromDateChange,
  onToDateChange,
  onApplyRange,
  onReload,
  pushToast,
  busy,
  planning,
  projection,
  appliedLeadTime,
  onApplyPlanning,
  projectionPeriode,
  onProjectionPeriodeChange,
  onImportProjection,
  loadPlanning,
  loadProjection,
  initialView,
}: {
  color: string;
  summary: Summary | null;
  stock: StockItem[];
  entity: WarehouseEntity;
  user: WorkspaceUser;
  fromDate: string;
  toDate: string;
  onFromDateChange: (v: string) => void;
  onToDateChange: (v: string) => void;
  onApplyRange: () => void;
  onReload: () => void;
  pushToast: (tone: ToastTone, message: string) => void;
  busy: boolean;
  planning: PlanningPayload | null;
  projection: ProjectionPayload | null;
  appliedLeadTime: string;
  onApplyPlanning: (leadTimeOverride: string) => void;
  projectionPeriode: string;
  onProjectionPeriodeChange: (v: string) => void;
  onImportProjection: (rows: TabularRow[]) => Promise<ImportResult>;
  loadPlanning: (opts?: { silent?: boolean; leadTime?: string }) => void | Promise<void>;
  loadProjection: (opts?: { silent?: boolean }) => void | Promise<void>;
  initialView?: HubView;
}) {
  const manager = canManage(user.role);
  const entityLabel = entity === 'EPIC' ? 'CV. EPIC' : 'PT. GEA';
  const [hubView, setHubView] = useState<HubView>(initialView ?? 'menu');
  const [stockFilter, setStockFilter] = useState<'ALL' | 'AMAN' | 'MENIPIS' | 'HABIS' | 'MINUS'>('ALL');
  const [stockQ, setStockQ] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [page, setPage] = useState(1);

  const [aksiOpen, setAksiOpen] = useState(false);
  const aksiRef = useRef<HTMLDivElement | null>(null);
  const [rowMenuKode, setRowMenuKode] = useState<string | null>(null);
  const rowMenuRef = useRef<HTMLDivElement | null>(null);

  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledger, setLedger] = useState<LedgerPayload | null>(null);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerSku, setLedgerSku] = useState<StockItem | null>(null);
  const [ledgerPick, setLedgerPick] = useState('');

  const [editOpen, setEditOpen] = useState(false);
  const [editSku, setEditSku] = useState<StockItem | null>(null);
  const [editMin, setEditMin] = useState('');
  const [editHpp, setEditHpp] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  const [saldoOpen, setSaldoOpen] = useState(false);
  const [saldoPick, setSaldoPick] = useState('');
  const [saldoCurrent, setSaldoCurrent] = useState<number | null>(null);
  const [saldoLoading, setSaldoLoading] = useState(false);
  const [saldoValue, setSaldoValue] = useState('');
  const [saldoReason, setSaldoReason] = useState('');
  const [saldoBusy, setSaldoBusy] = useState(false);
  const [saldoTab, setSaldoTab] = useState<'single' | 'bulk'>('single');
  const [saldoBulkFileName, setSaldoBulkFileName] = useState('');
  const [saldoBulkRows, setSaldoBulkRows] = useState<TabularRow[]>([]);
  const [saldoBulkParseError, setSaldoBulkParseError] = useState<string | null>(null);
  const [saldoBulkParsing, setSaldoBulkParsing] = useState(false);

  const [importOpen, setImportOpen] = useState(false);

  const [hppOpen, setHppOpen] = useState(false);
  const [hppImportOpen, setHppImportOpen] = useState(false);
  const [hppQ, setHppQ] = useState('');
  const [hppOnlyZero, setHppOnlyZero] = useState(false);
  const [hppDrafts, setHppDrafts] = useState<Record<string, string>>({});
  const [hppBusy, setHppBusy] = useState(false);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (aksiRef.current && !aksiRef.current.contains(e.target as Node)) setAksiOpen(false);
      if (rowMenuRef.current && !rowMenuRef.current.contains(e.target as Node)) setRowMenuKode(null);
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, []);

  useEffect(() => {
    if (initialView) setHubView(initialView);
  }, [initialView]);

  useEffect(() => {
    if (hubView === 'rop') void loadPlanning();
    if (hubView === 'projection') void loadProjection();
  }, [hubView, loadPlanning, loadProjection]);

  useEffect(() => {
    if (!saldoOpen || !saldoPick) {
      setSaldoCurrent(null);
      setSaldoLoading(false);
      return;
    }
    let cancelled = false;
    setSaldoCurrent(null);
    setSaldoLoading(true);
    fetch(`/api/warehouse/${entity.toLowerCase()}/stock/${encodeURIComponent(saldoPick)}`, { cache: 'no-store' })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || 'Gagal memuat saldo awal SKU.');
        const baseline = Number(json?.stokAwal);
        if (!Number.isFinite(baseline)) throw new Error('Saldo awal SKU tidak valid.');
        return baseline;
      })
      .then((baseline) => {
        if (cancelled) return;
        setSaldoCurrent(baseline);
        setSaldoValue(String(baseline));
      })
      .catch((e: any) => {
        if (cancelled) return;
        setSaldoCurrent(null);
        pushToast('error', e?.message || 'Gagal memuat saldo awal SKU.');
      })
      .finally(() => {
        if (!cancelled) setSaldoLoading(false);
      });
    return () => { cancelled = true; };
  }, [saldoOpen, saldoPick, entity, pushToast]);

  const filteredStock = useMemo(() => {
    const q = stockQ.trim().toLowerCase();
    return stock.filter((s) => {
      if (!showInactive && !s.aktif) return false;
      if (stockFilter !== 'ALL' && s.status !== stockFilter) return false;
      if (!q) return true;
      return s.kodeBarang.toLowerCase().includes(q) || (s.namaBarang || '').toLowerCase().includes(q) || String(s.kategori || '').toLowerCase().includes(q);
    });
  }, [stock, stockFilter, stockQ, showInactive]);

  useEffect(() => { setPage(1); }, [stockFilter, stockQ, showInactive, fromDate, toDate]);
  const pagedStock = paginate(filteredStock, page, 10);

  const metrics = [
    { label: 'Total SKU Aktif', value: fmtInt(summary?.totalSkuAktif ?? 0), accent: color },
    { label: 'Total Sisa Stok', value: fmtInt(summary?.totalSisaStok ?? 0), accent: 'var(--text-main)' },
    { label: 'Total Nilai Sisa Stok', value: fmtRupiah(summary?.totalNilaiSisaStok ?? 0), accent: 'var(--success)', hint: summary?.totalNilaiSisaStokFifo !== undefined ? `FIFO: ${fmtRupiah(summary.totalNilaiSisaStokFifo)}` : undefined },
    { label: 'Total Stok Masuk', value: fmtInt(summary?.totalStokMasuk ?? 0), accent: 'var(--text-main)' },
    { label: 'Total Nilai Stok Masuk', value: fmtRupiah(summary?.totalNilaiStokMasuk ?? 0), accent: 'var(--success)' },
  ];

  function openHppModal() {
    setHppQ('');
    setHppOnlyZero(false);
    setHppDrafts({});
    setHppOpen(true);
  }

  const hppFiltered = useMemo(() => {
    const q = hppQ.trim().toLowerCase();
    return stock.filter((s) => {
      if (hppOnlyZero && Number(s.hppSatuan ?? 0) !== 0) return false;
      if (!q) return true;
      return s.kodeBarang.toLowerCase().includes(q) || (s.namaBarang || '').toLowerCase().includes(q);
    });
  }, [stock, hppQ, hppOnlyZero]);

  const hppChanges = useMemo(() => {
    const out: Array<{ kodeBarang: string; hppSatuan: number }> = [];
    for (const s of stock) {
      const draft = hppDrafts[s.kodeBarang];
      if (draft === undefined) continue;
      if (draft.trim() === '') continue;
      const val = Number(draft);
      if (!Number.isFinite(val) || val < 0) continue;
      const rounded = Math.round((val + Number.EPSILON) * 100) / 100;
      const origRounded = Math.round((Number(s.hppSatuan ?? 0) + Number.EPSILON) * 100) / 100;
      if (rounded !== origRounded) out.push({ kodeBarang: s.kodeBarang, hppSatuan: rounded });
    }
    return out;
  }, [stock, hppDrafts]);

  const hppInvalidCount = useMemo(() => {
    let bad = 0;
    for (const s of stock) {
      const draft = hppDrafts[s.kodeBarang];
      if (draft === undefined) continue;
      if (draft.trim() === '') { bad += 1; continue; }
      const val = Number(draft);
      if (!Number.isFinite(val) || val < 0) bad += 1;
    }
    return bad;
  }, [stock, hppDrafts]);

  async function submitHppBulk() {
    if (hppChanges.length === 0) { pushToast('info', 'Tidak ada perubahan HPP untuk disimpan.'); return; }
    if (hppInvalidCount > 0) { pushToast('error', 'Ada nilai HPP yang tidak valid. Periksa input bertanda salah.'); return; }
    setHppBusy(true);
    try {
      const res = await fetch(`/api/warehouse/${entity.toLowerCase()}/stock/hpp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: hppChanges }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || 'Gagal memperbarui HPP satuan.');
      const skipped = Array.isArray(json.skipped) ? json.skipped.length : 0;
      const updated = Number(json.updated ?? 0);
      if (skipped > 0) pushToast('warning', `HPP diperbarui: ${updated} SKU, dilewati: ${skipped} SKU.`);
      else pushToast('success', `HPP berhasil diperbarui untuk ${updated} SKU.`);
      setHppOpen(false);
      setHppDrafts({});
      onReload();
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal memperbarui HPP satuan.');
    } finally {
      setHppBusy(false);
    }
  }

  async function openLedger(sku: StockItem) {
    setLedgerSku(sku);
    setLedgerOpen(true);
    setLedger(null);
    setLedgerPage(1);
    setLedgerLoading(true);
    try {
      const qs = new URLSearchParams({ from: fromDate, to: toDate });
      const res = await fetch(`/api/warehouse/${entity.toLowerCase()}/stock/${encodeURIComponent(sku.kodeBarang)}/ledger?${qs.toString()}`, { cache: 'no-store' });
      const json = (await res.json()) as LedgerPayload;
      if (!res.ok || !json.ok) throw new Error(json.error || 'Gagal memuat kartu stok.');
      setLedger(json);
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal memuat kartu stok.');
      setLedger({ ok: false, error: e?.message || 'Gagal memuat kartu stok.', rows: [] });
    } finally {
      setLedgerLoading(false);
    }
  }

  function openSaldoAwal(sku?: StockItem) {
    setAksiOpen(false);
    setRowMenuKode(null);
    setSaldoPick(sku?.kodeBarang ?? '');
    setSaldoCurrent(null);
    setSaldoLoading(false);
    setSaldoValue('');
    setSaldoReason('');
    setSaldoBusy(false);
    setSaldoTab('single');
    setSaldoBulkFileName('');
    setSaldoBulkRows([]);
    setSaldoBulkParseError(null);
    setSaldoBulkParsing(false);
    setSaldoOpen(true);
  }

  async function handleSaldoBulkFile(file: File | null) {
    setSaldoBulkParseError(null);
    setSaldoBulkRows([]);
    setSaldoBulkFileName(file?.name || '');
    if (!file) return;
    setSaldoBulkParsing(true);
    try {
      const parsed = await parseTabularFile(file);
      if (parsed.length === 0) {
        setSaldoBulkParseError('File kosong atau format header tidak dikenali.');
        return;
      }
      setSaldoBulkRows(parsed);
    } catch (e: any) {
      setSaldoBulkParseError(e?.message || 'Gagal membaca file.');
    } finally {
      setSaldoBulkParsing(false);
    }
  }

  function downloadSaldoAwalTemplate() {
    const rows = stock.map((s) => {
      const saldo = Number(s.stokAwal);
      return [s.kodeBarang, s.namaBarang, Number.isFinite(saldo) ? saldo : 0];
    });
    downloadCsv(
      `template_saldo_awal_${entity.toLowerCase()}_${fromDate}_sd_${toDate}.csv`,
      ['kode_barang', 'nama_barang', 'stok_awal'],
      rows
    );
  }

  async function submitBulkSaldoAwal() {
    if (saldoBulkRows.length === 0) {
      pushToast('error', 'Pilih file CSV/XLSX terlebih dahulu.');
      return;
    }
    if (saldoBulkRows.length > 500) {
      pushToast('error', 'Maksimal 500 baris per import saldo awal.');
      return;
    }
    setSaldoBusy(true);
    try {
      const items = saldoBulkRows.map((r) => {
        const kode = String(r.kode_barang ?? r['kode barang'] ?? '').trim();
        const rawSaldo = r.stok_awal ?? r['stok awal'] ?? '';
        const stokNum = normalizeNumber(rawSaldo, NaN);
        return { kodeBarang: kode, stokAwal: Number.isFinite(stokNum) ? stokNum : null };
      });
      const res = await fetch(`/api/warehouse/${entity.toLowerCase()}/stock/saldo-awal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || 'Gagal import saldo awal.');
      const updated = Number(json.updated) || 0;
      const skipped = Number(json.skipped) || 0;
      const notFound = Number(json.notFound) || 0;
      pushToast(
        skipped > 0 || notFound > 0 ? 'warning' : 'success',
        `Import saldo awal: ${updated} diperbarui, ${skipped} dilewati, ${notFound} tidak ditemukan.`
      );
      setSaldoOpen(false);
      onReload();
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal import saldo awal.');
    } finally {
      setSaldoBusy(false);
    }
  }

  async function submitSetSaldoAwal() {
    if (!saldoPick) { pushToast('error', 'Pilih SKU / barang terlebih dahulu.'); return; }
    const val = saldoValue.trim() === '' ? NaN : Number(saldoValue);
    if (!Number.isFinite(val) || val < 0) { pushToast('error', 'Saldo awal baru harus berupa angka >= 0.'); return; }
    setSaldoBusy(true);
    try {
      const res = await fetch(`/api/warehouse/${entity.toLowerCase()}/stock/${encodeURIComponent(saldoPick)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stokAwal: val, catatan: saldoReason.trim() || undefined }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || 'Gagal memperbarui saldo awal.');
      const saved = Number(json.row?.stokAwal ?? val);
      pushToast('success', `Saldo awal ${saldoPick} diperbarui menjadi ${fmtNum(saved)}.`);
      setSaldoOpen(false);
      onReload();
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal memperbarui saldo awal.');
    } finally {
      setSaldoBusy(false);
    }
  }

  function openEditMin(sku: StockItem) {
    setEditSku(sku);
    setEditMin(String(sku.minStok ?? 0));
    setEditHpp(String(sku.hppSatuan ?? 0));
    setEditOpen(true);
  }

  async function submitEditMin() {
    if (!editSku) return;
    const val = Number(editMin);
    if (!Number.isFinite(val) || val < 0) { pushToast('error', 'Min stok harus angka >= 0.'); return; }
    const hpp = Number(editHpp);
    if (!Number.isFinite(hpp) || hpp < 0) { pushToast('error', 'HPP satuan harus angka >= 0.'); return; }
    setEditBusy(true);
    try {
      const res = await fetch(`/api/warehouse/${entity.toLowerCase()}/stock/${encodeURIComponent(editSku.kodeBarang)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ minStok: val, hppSatuan: hpp }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || 'Gagal memperbarui min stok / HPP.');
      pushToast('success', `Min stok & HPP ${editSku.kodeBarang} diperbarui.`);
      setEditOpen(false);
      onReload();
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal memperbarui min stok / HPP.');
    } finally {
      setEditBusy(false);
    }
  }

  function onExportCsv() {
    const rows = filteredStock.map((s) => [s.kodeBarang, s.namaBarang, s.satuan || '', s.kategori || '', fmtNum(s.stokAwal), fmtNum(s.stokMasuk), fmtNum(s.stokKeluar), fmtNum(s.sisa), fmtNum(s.minStok), s.status, s.aktif ? 'AKTIF' : 'NONAKTIF']);
    downloadCsv(`stok_${entity.toLowerCase()}_${fromDate}_sd_${toDate}.csv`, ['kode_barang', 'nama_barang', 'satuan', 'kategori', 'stok_awal', 'stok_masuk', 'stok_keluar', 'sisa', 'min_stok', 'status', 'aktif'], rows);
    setAksiOpen(false);
    pushToast('success', 'Export CSV stok berhasil diunduh.');
  }

  const ledgerRows = ledger?.rows ?? [];
  const ledgerPaged = paginate(ledgerRows, ledgerPage, 10);
  const skuInfo = ledger?.sku || (ledgerSku ? { kodeBarang: ledgerSku.kodeBarang, namaBarang: ledgerSku.namaBarang, kategori: ledgerSku.kategori ?? null, satuan: ledgerSku.satuan, minStok: ledgerSku.minStok, aktif: ledgerSku.aktif } : null);

  const skuOptions = useMemo(() => stock.map((s) => ({
    value: s.kodeBarang,
    label: `${s.kodeBarang} — ${s.namaBarang}`,
    subLabel: `${s.satuan || 'PCS'} · Sisa ${fmtNum(s.sisa)}`,
    keywords: `${s.namaBarang} ${s.kategori || ''}`,
  })), [stock]);

  const selectedLedgerSku = useMemo(() => stock.find((s) => s.kodeBarang === ledgerPick) ?? null, [stock, ledgerPick]);

  const saldoSkuOptions = useMemo<SearchableOption[]>(() => stock.map((s) => ({
    value: s.kodeBarang,
    label: `${s.kodeBarang} — ${s.namaBarang}`,
    subLabel: `${s.satuan || 'PCS'}${s.aktif ? '' : ' · Nonaktif'}`,
    keywords: `${s.namaBarang} ${s.kategori || ''}`,
  })), [stock]);

  const selectedSaldoSku = useMemo(() => stock.find((s) => s.kodeBarang === saldoPick) ?? null, [stock, saldoPick]);

  const saldoBulkPreview = useMemo(() => {
    const byUpper = new Map<string, StockItem>();
    for (const s of stock) byUpper.set(String(s.kodeBarang).trim().toUpperCase(), s);
    return saldoBulkRows.map((r, idx) => {
      const kodeBarang = String(r.kode_barang ?? r['kode barang'] ?? '').trim();
      const namaSheet = String(r.nama_barang ?? r['nama barang'] ?? '').trim();
      const rawSaldo = String(r.stok_awal ?? r['stok awal'] ?? '').trim();
      const saldoBaru = normalizeNumber(rawSaldo, NaN);
      const matched = kodeBarang ? byUpper.get(kodeBarang.toUpperCase()) : undefined;
      let status = 'Valid';
      let valid = true;
      if (!kodeBarang) {
        valid = false;
        status = 'Kode barang kosong';
      } else if (!Number.isFinite(saldoBaru) || saldoBaru < 0) {
        valid = false;
        status = 'Saldo awal tidak valid';
      } else if (!matched) {
        valid = false;
        status = 'SKU tidak ditemukan';
      }
      return {
        row: idx + 1,
        kodeBarang,
        namaBarang: namaSheet || matched?.namaBarang || '-',
        saldoLama: matched ? matched.stokAwal : null,
        saldoBaru,
        valid,
        status,
      };
    });
  }, [saldoBulkRows, stock]);
  const saldoBulkPreviewRows = saldoBulkPreview.slice(0, 20);
  const saldoValueNum = saldoValue.trim() === '' ? NaN : Number(saldoValue);
  const saldoValueInvalid = saldoValue.trim() !== '' && (!Number.isFinite(saldoValueNum) || saldoValueNum < 0);

  const overviewView = (
    <section style={{ marginTop: 14 }}>
      <div style={{ ...kpiGrid, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 12 }}>
        {metrics.map((m) => (
          <div key={m.label} style={{ ...panel, padding: '14px 16px', minWidth: 0 }}>
            <div style={{ fontSize: 12, color: 'var(--text-subtle)', fontWeight: 600 }}>{m.label}</div>
            <div style={{ marginTop: 6, fontSize: 22, fontWeight: 800, color: m.accent, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{m.value}</div>
            {m.hint ? <div style={{ marginTop: 4, fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600 }}>{m.hint}</div> : null}
          </div>
        ))}
      </div>

      <div style={panel}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', flex: 1 }}>
            <label style={lbl}><span>Dari</span><input type="date" value={fromDate} onChange={(e) => onFromDateChange(e.target.value)} style={{ ...inputStyle, width: 150 }} /></label>
            <label style={lbl}><span>Sampai</span><input type="date" value={toDate} onChange={(e) => onToDateChange(e.target.value)} style={{ ...inputStyle, width: 150 }} /></label>
            <button type="button" className="wms-btn" style={{ minHeight: 40, padding: '8px 12px' }} onClick={onApplyRange} disabled={busy}>Terapkan</button>
            <label style={lbl}><span>Status</span>
              <select value={stockFilter} onChange={(e) => setStockFilter(e.target.value as any)} style={{ ...inputStyle, width: 150 }}>
                <option value="ALL">Semua</option>
                <option value="AMAN">AMAN</option>
                <option value="MENIPIS">MENIPIS</option>
                <option value="HABIS">HABIS</option>
                <option value="MINUS">MINUS</option>
              </select>
            </label>
            <label style={{ ...lbl, flex: 1, minWidth: 220, maxWidth: 340 }}><span>Pencarian</span>
              <input value={stockQ} onChange={(e) => setStockQ(e.target.value)} placeholder="Cari kode / nama / kategori..." style={inputStyle} />
            </label>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-muted)', paddingBottom: 10, cursor: 'pointer' }}>
              <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
              Tampilkan nonaktif
            </label>
            {stockQ && <button type="button" style={buttonGhost} onClick={() => setStockQ('')}>Reset</button>}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingBottom: 2 }}>
            <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>Menampilkan <strong style={{ color: 'var(--text-main)' }}>{filteredStock.length}</strong> SKU</div>
            <div ref={aksiRef} style={{ position: 'relative' }}>
              <button type="button" className="wms-btn" style={{ minHeight: 38, padding: '8px 12px' }} onClick={() => setAksiOpen((v) => !v)}>⋮ Aksi</button>
              {aksiOpen && (
                <div style={menuBox}>
                  <button type="button" style={menuItem} onClick={onExportCsv}>Export Data Stok (CSV)</button>
                  <ExportGsheetButton
                    entity={entity}
                    report="stock_summary"
                    filters={{ from: fromDate, to: toDate }}
                    label="Export ke Google Sheets"
                    style={menuItem}
                    onToast={pushToast}
                  />
                  {manager && <button type="button" style={menuItem} onClick={() => { setAksiOpen(false); setImportOpen(true); }}>Import Data Stok (CSV/XLSX)</button>}
                  {manager && <button type="button" style={menuItem} onClick={() => { setAksiOpen(false); openHppModal(); }}>Set HPP Satuan</button>}
                  {manager && <button type="button" style={menuItem} onClick={() => { setAksiOpen(false); setHppImportOpen(true); }}>Import HPP (CSV/XLSX)</button>}
                  {manager && <button type="button" style={menuItem} onClick={() => openSaldoAwal()}>Set Saldo Awal</button>}
                </div>
              )}
            </div>
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ ...tableStyle, minWidth: 760 }}>
            <thead>
              <tr>
                <th style={th}>Kode</th>
                <th style={th}>Nama Barang</th>
                <th style={{ ...th, textAlign: 'right' }}>Awal</th>
                <th style={{ ...th, textAlign: 'right' }}>Masuk</th>
                <th style={{ ...th, textAlign: 'right' }}>Keluar</th>
                <th style={{ ...th, textAlign: 'right' }}>Sisa</th>
                <th style={th}>Status</th>
                <th style={{ ...th, width: 48, textAlign: 'center' }}>⋮</th>
              </tr>
            </thead>
            <tbody>
              {pagedStock.length === 0 ? (
                <tr><td style={td} colSpan={8}><span style={{ color: 'var(--text-subtle)' }}>Tidak ada data stok.</span></td></tr>
              ) : (
                pagedStock.map((r) => (
                  <tr key={r.kodeBarang} onClick={() => void openLedger(r)} style={{ cursor: 'pointer' }}>
                    <td style={{ ...td, fontWeight: 600, color: 'var(--text-main)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span>{r.kodeBarang}</span>
                        {!r.aktif && <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 999, background: 'var(--surface-muted)', color: 'var(--text-subtle)', border: '1px solid var(--border-subtle)' }}>Nonaktif</span>}
                      </div>
                    </td>
                    <td style={{ ...td, color: 'var(--text-main)', fontWeight: 500 }}>{r.namaBarang}</td>
                    <td style={numTd}>{fmtNum(r.stokAwal)}</td>
                    <td style={{ ...numTd, color: 'var(--success)' }}>{fmtNum(r.stokMasuk)}</td>
                    <td style={{ ...numTd, color: '#D97706' }}>{fmtNum(r.stokKeluar)}</td>
                    <td style={{ ...numTd, fontWeight: 800, color: r.sisa < 0 ? 'var(--danger)' : 'var(--text-main)' }}>{fmtNum(r.sisa)}</td>
                    <td style={td}><StatusPill status={r.status} /></td>
                    <td style={{ ...td, textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ position: 'relative', display: 'inline-block' }} ref={rowMenuKode === r.kodeBarang ? rowMenuRef : null}>
                        <button type="button" className="wms-btn" style={{ minHeight: 30, padding: '4px 8px' }} onClick={() => setRowMenuKode((k) => (k === r.kodeBarang ? null : r.kodeBarang))}>⋮</button>
                        {rowMenuKode === r.kodeBarang && (
                          <div style={{ ...menuBox, right: 0, left: 'auto', minWidth: 170 }}>
                            <button type="button" style={menuItem} onClick={() => { setRowMenuKode(null); void openLedger(r); }}>Kartu Stok</button>
                            {manager && <button type="button" style={menuItem} onClick={() => openSaldoAwal(r)}>Set Saldo Awal</button>}
                            {manager && <button type="button" style={menuItem} onClick={() => { setRowMenuKode(null); openEditMin(r); }}>Edit Min Stok &amp; HPP</button>}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          <TablePagination total={filteredStock.length} page={page} pageSize={10} onPageChange={setPage} />
        </div>
        <p style={{ margin: '10px 0 0', fontSize: 11, color: 'var(--text-subtle)' }}>
          * Sisa = Stok Awal (s.d. sebelum periode) + Masuk - Keluar + Penyesuaian Opname (APPROVED) pada rentang tanggal. Outbound dihitung saat status PICKED/DISPATCHED/DELIVERED.
        </p>
      </div>
    </section>
  );

  const ledgerCardView = (
    <div style={{ ...panel, marginTop: 14 }}>
      <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>Kartu Stok / Ledger</div>
      <div style={{ marginTop: 4, fontSize: 12, color: 'var(--text-subtle)' }}>
        Pilih SKU untuk membuka kartu stok, mutasi, dan valuasi FIFO pada rentang tanggal aktif (<b>{fromDate}</b> s.d. <b>{toDate}</b>).
      </div>
      <div style={{ marginTop: 14, display: 'grid', gap: 10, maxWidth: 560 }}>
        <label style={lbl}>
          <span>Pilih SKU</span>
          <SearchableSelect
            value={ledgerPick}
            onChange={setLedgerPick}
            options={skuOptions}
            placeholder="Cari kode / nama barang..."
            allowManual={false}
            emptyText="SKU tidak ditemukan."
          />
        </label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button
            type="button"
            className="wms-btn"
            style={{ minHeight: 38, padding: '8px 12px', borderColor: color, color }}
            disabled={!selectedLedgerSku}
            onClick={() => { if (selectedLedgerSku) void openLedger(selectedLedgerSku); }}
          >
            Buka Kartu Stok
          </button>
          {selectedLedgerSku && (
            <span style={{ fontSize: 12, color: 'var(--text-subtle)' }}>
              Sisa saat ini: <b style={{ color: 'var(--text-main)' }}>{fmtNum(selectedLedgerSku.sisa)}</b> {selectedLedgerSku.satuan || 'PCS'}
            </span>
          )}
        </div>
      </div>
      <div style={{ marginTop: 14, padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)', fontSize: 12, color: 'var(--text-subtle)' }}>
        Tip: Anda juga bisa klik baris SKU di <button type="button" style={{ ...buttonGhost, padding: 0, border: 'none', background: 'transparent', color, fontWeight: 700, cursor: 'pointer' }} onClick={() => setHubView('overview')}>Ringkasan &amp; Sisa Stok</button> untuk membuka kartu stok secara langsung.
      </div>
    </div>
  );

  return (
    <section style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        {hubView !== 'menu' && (
          <button type="button" style={buttonGhost} onClick={() => setHubView('menu')}>← Kembali</button>
        )}
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)' }}>
          Kontrol Stok{hubView !== 'menu' ? ` / ${VIEW_TITLE[hubView]}` : ''}
        </div>
        <span style={{ fontSize: 10, fontWeight: 800, color, background: 'var(--surface)7ed', border: '1px solid var(--brand-border)', borderRadius: 999, padding: '2px 8px' }}>{entityLabel}</span>
        {busy ? <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>Memuat…</span> : null}
      </div>

      {hubView === 'menu' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
          {MENU.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setHubView(m.key)}
              style={{ ...panel, textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 8, border: '1px solid rgba(226,232,240,0.9)' }}
            >
              <span style={iconBox(color)}><HubIcon name={m.icon} size={20} /></span>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{m.label}</div>
              <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{m.desc}</div>
              <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-subtle)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                {m.key === 'overview' ? `${fmtInt(summary?.totalSkuAktif ?? 0)} SKU aktif`
                  : m.key === 'master' ? 'Data master barang'
                  : m.key === 'rop' ? `${planning?.summary.orderNow ?? 0} order now`
                  : m.key === 'projection' ? `Periode ${projectionPeriode}`
                  : 'Buka per SKU'}
              </div>
            </button>
          ))}
        </div>
      )}

      {hubView === 'overview' && overviewView}

      {hubView === 'master' && (
        <div style={{ marginTop: 14, display: 'grid', gap: 12 }}>
          <MasterProdukPanel entity={entity} user={user} pushToast={pushToast} onReloadStock={onReload} />
        </div>
      )}

      {hubView === 'rop' && (
        <div style={{ marginTop: 14, display: 'grid', gap: 12 }}>
          <RopPlanningPanel entity={entity} color={color} busy={busy} planning={planning} appliedLeadTime={appliedLeadTime} onApplyPlanning={onApplyPlanning} pushToast={pushToast} />
        </div>
      )}

      {hubView === 'projection' && (
        <div style={{ marginTop: 14, display: 'grid', gap: 12 }}>
          <ProjectionPlanningPanel entity={entity} color={color} busy={busy} user={user} projection={projection} projectionPeriode={projectionPeriode} onProjectionPeriodeChange={onProjectionPeriodeChange} onImportProjection={onImportProjection} pushToast={pushToast} />
        </div>
      )}

      {hubView === 'ledger' && ledgerCardView}

      {/* Kartu Stok */}
      <DialogModal
        open={ledgerOpen}
        title="Kartu Stok"
        description={skuInfo ? `${skuInfo.kodeBarang} — ${skuInfo.namaBarang}` : 'Detail mutasi stok SKU'}
        cancelLabel="Tutup"
        maxWidth={880}
        onClose={() => setLedgerOpen(false)}
      >
        {skuInfo && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10, marginBottom: 14 }}>
            <Info label="Kode" value={skuInfo.kodeBarang} />
            <Info label="Nama" value={skuInfo.namaBarang} />
            <Info label="Satuan / Kategori" value={`${skuInfo.satuan || 'PCS'}${skuInfo.kategori ? ` · ${skuInfo.kategori}` : ''}`} />
            <Info label="Min Stok" value={fmtNum(Number(skuInfo.minStok || 0))} />
            <Info label="Sisa (periode)" value={fmtNum(Number(ledger?.sisa ?? 0))} accent={Number(ledger?.sisa ?? 0) < 0 ? 'var(--danger)' : 'var(--text-main)'} />
            <Info label="Status" value={<StatusPill status={String(ledger?.status || '-')} />} />
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10, fontSize: 12, color: 'var(--text-muted)' }}>
          <span>Periode: <strong style={{ color: 'var(--text-main)' }}>{fromDate}</strong> s/d <strong style={{ color: 'var(--text-main)' }}>{toDate}</strong></span>
          <span>Saldo Awal: <strong style={{ color: 'var(--text-main)' }}>{fmtNum(Number(ledger?.openingBalance ?? 0))}</strong></span>
          <span>Masuk: <strong style={{ color: 'var(--success)' }}>{fmtNum(Number(ledger?.totalMasuk ?? 0))}</strong></span>
          <span>Keluar: <strong style={{ color: '#D97706' }}>{fmtNum(Number(ledger?.totalKeluar ?? 0))}</strong></span>
          <span>Penyesuaian Opname: <strong style={{ color: '#7C3AED' }}>{fmtNum(Number(ledger?.penyesuaianOpname ?? 0))}</strong></span>
        </div>
        <div style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 10 }}>
          <table style={{ ...tableStyle, minWidth: 760 }}>
            <thead>
              <tr>
                <th style={th}>Tanggal</th>
                <th style={th}>No Dokumen</th>
                <th style={th}>Jenis</th>
                <th style={th}>Keterangan</th>
                <th style={{ ...th, textAlign: 'right' }}>Qty</th>
                <th style={{ ...th, textAlign: 'right' }}>Saldo Berjalan</th>
              </tr>
            </thead>
            <tbody>
              {ledgerLoading ? (
                <tr><td style={td} colSpan={6}><span style={{ color: 'var(--text-subtle)' }}>Memuat kartu stok...</span></td></tr>
              ) : ledgerPaged.length === 0 ? (
                <tr><td style={td} colSpan={6}><span style={{ color: 'var(--text-subtle)' }}>Tidak ada mutasi pada rentang tanggal ini.</span></td></tr>
              ) : ledgerPaged.map((r) => {
                const isAdj = r.jenis === 'PENYESUAIAN';
                const rowColor = isAdj ? '#7C3AED' : r.jenis === 'INBOUND' ? 'var(--success)' : '#D97706';
                const jenisLabel = isAdj ? 'Penyesuaian' : r.jenis === 'INBOUND' ? 'Masuk' : 'Keluar';
                const qtyLabel = isAdj
                  ? r.qtyMasuk > 0 ? `+${fmtNum(r.qtyMasuk)}` : r.qtyKeluar > 0 ? `-${fmtNum(r.qtyKeluar)}` : '0'
                  : r.jenis === 'INBOUND' ? `+${fmtNum(r.qtyMasuk)}` : `-${fmtNum(r.qtyKeluar)}`;
                return (
                  <tr key={r.id}>
                    <td style={td}>{r.tanggal}</td>
                    <td style={{ ...td, fontWeight: 600 }}>{r.noDokumen}</td>
                    <td style={td}>
                      <span style={{ fontSize: 11, fontWeight: 700, color: rowColor }}>{jenisLabel}</span>
                      <span style={{ marginLeft: 6, fontSize: 10, color: 'var(--text-subtle)' }}>{r.status}</span>
                    </td>
                    <td style={{ ...td, whiteSpace: 'normal', minWidth: 180 }}>{r.keterangan}</td>
                    <td style={{ ...numTd, color: rowColor, fontWeight: 700 }}>
                      {qtyLabel}
                      {r.nilaiFifo !== undefined ? <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text-subtle)' }}>FIFO: {fmtRupiah(r.nilaiFifo)}</div> : null}
                    </td>
                    <td style={{ ...numTd, fontWeight: 700, color: r.saldoBerjalan < 0 ? 'var(--danger)' : 'var(--text-main)' }}>{fmtNum(r.saldoBerjalan)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <TablePagination total={ledgerRows.length} page={ledgerPage} pageSize={10} onPageChange={setLedgerPage} />

        {ledger?.fifo && (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)', marginBottom: 8 }}>Valuasi &amp; Layer FIFO Tersisa</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, marginBottom: 10 }}>
              <Info label="Total Nilai Sisa (FIFO)" value={fmtRupiah(Number(ledger.fifo.totalNilaiSisaFifo ?? 0))} />
              <Info label="Rata-rata Harga FIFO / unit" value={fmtRupiah(Number(ledger.fifo.avgCostFifo ?? 0))} />
            </div>
            {ledger.fifo.fallbackHppUsed ? (
              <div style={{ marginBottom: 8, fontSize: 11, color: '#D97706', background: 'var(--surface)beb', border: '1px solid #fde68a', borderRadius: 8, padding: '6px 10px' }}>
                Sebagian layer memakai fallback HPP (lot inbound berharga 0 atau stok awal tanpa lot).
              </div>
            ) : null}
            <div style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 10 }}>
              <table style={{ ...tableStyle, minWidth: 680 }}>
                <thead>
                  <tr>
                    <th style={th}>Tanggal Lot</th>
                    <th style={th}>No Dokumen</th>
                    <th style={{ ...th, textAlign: 'right' }}>Qty Sisa</th>
                    <th style={{ ...th, textAlign: 'right' }}>Harga / Unit</th>
                    <th style={{ ...th, textAlign: 'right' }}>Subtotal</th>
                    <th style={th}>Sumber Harga</th>
                  </tr>
                </thead>
                <tbody>
                  {ledger.fifo.remainingLayers.length === 0 ? (
                    <tr><td style={td} colSpan={6}><span style={{ color: 'var(--text-subtle)' }}>Tidak ada layer tersisa.</span></td></tr>
                  ) : ledger.fifo.remainingLayers.map((l, idx) => (
                    <tr key={`${l.tanggal}-${l.noDokumen || '-'}-${idx}`}>
                      <td style={td}>{l.tanggal || '-'}</td>
                      <td style={td}>{l.noDokumen || '-'}</td>
                      <td style={numTd}>{fmtNum(l.qtySisa)}</td>
                      <td style={numTd}>{fmtRupiah(l.hargaSatuan)}</td>
                      <td style={numTd}>{fmtRupiah(l.nilai)}</td>
                      <td style={td}>
                        {l.isFallbackHpp ? (
                          <span style={{ display: 'inline-block', padding: '3px 8px', borderRadius: 999, fontSize: 10, fontWeight: 700, color: '#D97706', background: '#fef3c7', border: '1px solid #fde68a' }}>Fallback HPP</span>
                        ) : (
                          <span style={{ display: 'inline-block', padding: '3px 8px', borderRadius: 999, fontSize: 10, fontWeight: 700, color: 'var(--success)', background: '#edf7f1', border: '1px solid #c9e8d5' }}>Lot PO/Inbound</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </DialogModal>

      {/* Set Saldo Awal */}
      <DialogModal
        open={saldoOpen}
        title="Set Saldo Awal"
        description={saldoTab === 'single'
          ? 'Ubah saldo awal baseline (stok_awal) untuk satu SKU.'
          : 'Import massal saldo awal (stok_awal) dari CSV/XLSX. Hanya SKU yang sudah terdaftar yang diperbarui.'}
        confirmLabel={saldoBusy ? 'Menyimpan...' : saldoTab === 'single' ? 'Simpan Saldo Awal' : 'Simpan Import Saldo Awal'}
        cancelLabel="Batal"
        busy={saldoBusy}
        confirmDisabled={saldoBusy || (saldoTab === 'single'
          ? (saldoLoading || !saldoPick || saldoValue.trim() === '' || saldoValueInvalid)
          : (saldoBulkParsing || saldoBulkRows.length === 0 || saldoBulkRows.length > 500))}
        onClose={() => { if (!saldoBusy) setSaldoOpen(false); }}
        onConfirm={() => {
          if (saldoTab === 'single') void submitSetSaldoAwal();
          else void submitBulkSaldoAwal();
        }}
        maxWidth={saldoTab === 'bulk' ? 900 : 620}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="wms-btn"
              style={{
                minHeight: 32,
                padding: '6px 12px',
                fontWeight: 700,
                background: saldoTab === 'single' ? 'var(--brand-soft)' : 'var(--surface)',
                borderColor: saldoTab === 'single' ? 'var(--brand-border)' : 'var(--border-subtle)',
                color: saldoTab === 'single' ? color : 'var(--text-muted)',
              }}
              onClick={() => setSaldoTab('single')}
              disabled={saldoBusy}
            >
              Satuan
            </button>
            <button
              type="button"
              className="wms-btn"
              style={{
                minHeight: 32,
                padding: '6px 12px',
                fontWeight: 700,
                background: saldoTab === 'bulk' ? 'var(--brand-soft)' : 'var(--surface)',
                borderColor: saldoTab === 'bulk' ? 'var(--brand-border)' : 'var(--border-subtle)',
                color: saldoTab === 'bulk' ? color : 'var(--text-muted)',
              }}
              onClick={() => setSaldoTab('bulk')}
              disabled={saldoBusy}
            >
              Import Massal
            </button>
          </div>

          {saldoTab === 'single' ? (
            <>
              <label style={lbl}>
                <span>Pilih SKU / Barang</span>
                <SearchableSelect
                  value={saldoPick}
                  onChange={setSaldoPick}
                  options={saldoSkuOptions}
                  placeholder="Cari kode / nama barang..."
                  allowManual={false}
                  emptyText="SKU tidak ditemukan."
                />
              </label>
              {saldoPick && (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
                  <Info label="SKU" value={saldoPick} />
                  <Info label="Nama Barang" value={selectedSaldoSku?.namaBarang || '-'} />
                  <Info
                    label="Saldo Awal Baseline Saat Ini"
                    value={saldoLoading ? 'Memuat…' : saldoCurrent === null ? '-' : `${fmtNum(saldoCurrent)} ${selectedSaldoSku?.satuan || 'PCS'}`}
                    accent={color}
                  />
                </div>
              )}
              <label style={lbl}>
                <span>Saldo Awal Baru (Baseline)</span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={saldoValue}
                  onChange={(e) => setSaldoValue(e.target.value)}
                  placeholder="0"
                  disabled={saldoLoading}
                  style={{ ...inputStyle, borderColor: saldoValueInvalid ? 'var(--danger)' : undefined }}
                />
              </label>
              {saldoValueInvalid && <div style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 600 }}>Saldo awal harus berupa angka &gt;= 0.</div>}
              <label style={lbl}>
                <span>Alasan / Catatan (opsional)</span>
                <textarea
                  value={saldoReason}
                  onChange={(e) => setSaldoReason(e.target.value)}
                  style={{ ...inputStyle, minHeight: 70, height: 'auto', resize: 'vertical' }}
                  placeholder="Contoh: koreksi baseline stok awal"
                />
              </label>
              <div style={{ padding: '9px 11px', borderRadius: 9, background: 'var(--warning-soft)', border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)', color: 'var(--warning)', fontSize: 11.5, fontWeight: 600, lineHeight: 1.55 }}>
                Mengubah baseline stok_awal akan menggeser saldo di semua periode &amp; layer FIFO. Data stock opname tidak diubah.
              </div>
            </>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="wms-btn" style={buttonGhost} onClick={downloadSaldoAwalTemplate} disabled={saldoBusy}>
                  Download Template CSV
                </button>
              </div>
              <label style={lbl}>
                <span>Upload File (.csv / .xlsx, maks. 5 MB)</span>
                <input
                  type="file"
                  accept=".csv,.xlsx,.xls"
                  disabled={saldoBusy || saldoBulkParsing}
                  onChange={(e) => void handleSaldoBulkFile(e.target.files?.[0] ?? null)}
                  style={{ fontSize: 13 }}
                />
              </label>
              {saldoBulkFileName ? (
                <div style={{ fontSize: 12, color: '#475569' }}>
                  File: <b>{saldoBulkFileName}</b> · <b>{saldoBulkRows.length}</b> baris terdeteksi
                  {saldoBulkRows.length > 500 ? ' (melebihi batas 500 baris)' : ''}
                </div>
              ) : null}
              {saldoBulkParseError ? (
                <div style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid #fecaca', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 12, fontWeight: 600 }}>
                  {saldoBulkParseError}
                </div>
              ) : null}
              {saldoBulkRows.length > 500 ? (
                <div style={{ fontSize: 11.5, color: 'var(--danger)', fontWeight: 600 }}>
                  Maksimal 500 baris per import. Pecah file menjadi beberapa bagian.
                </div>
              ) : null}
              {saldoBulkPreviewRows.length > 0 ? (
                <div style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 10 }}>
                  <table style={tableStyle}>
                    <thead>
                      <tr>
                        <th style={th}>Kode Barang</th>
                        <th style={th}>Nama Barang</th>
                        <th style={{ ...th, textAlign: 'right' }}>Saldo Lama</th>
                        <th style={{ ...th, textAlign: 'right' }}>Saldo Baru</th>
                        <th style={th}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {saldoBulkPreviewRows.map((r) => (
                        <tr key={r.row}>
                          <td style={td}>{r.kodeBarang || '-'}</td>
                          <td style={td}>{r.namaBarang}</td>
                          <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{r.saldoLama === null ? '-' : fmtNum(r.saldoLama)}</td>
                          <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{Number.isFinite(r.saldoBaru) ? fmtNum(r.saldoBaru) : '-'}</td>
                          <td style={td}>
                            <span style={{
                              display: 'inline-block',
                              padding: '3px 8px',
                              borderRadius: 999,
                              fontSize: 10,
                              fontWeight: 700,
                              color: r.valid ? 'var(--success)' : 'var(--danger)',
                              background: r.valid ? '#edf7f1' : '#FBECEC',
                              border: `1px solid ${r.valid ? '#c9e8d5' : '#fecaca'}`,
                            }}>
                              {r.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
              {saldoBulkRows.length > 20 ? (
                <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
                  Menampilkan 20 baris pertama dari {saldoBulkRows.length} baris.
                </div>
              ) : null}
              <div style={{ padding: '9px 11px', borderRadius: 9, background: 'var(--warning-soft)', border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)', color: 'var(--warning)', fontSize: 11.5, fontWeight: 600, lineHeight: 1.55 }}>
                Header template: <b>kode_barang,nama_barang,stok_awal</b>. Hanya kolom stok_awal yang diperbarui; SKU tidak dikenal tidak ditambahkan. Data stock opname tidak diubah.
              </div>
            </>
          )}
        </div>
      </DialogModal>

      {/* Edit Min Stok & HPP */}
      <DialogModal
        open={editOpen}
        title="Edit Min Stok & HPP"
        description={editSku ? `${editSku.kodeBarang} — ${editSku.namaBarang}` : undefined}
        confirmLabel={editBusy ? 'Menyimpan...' : 'Simpan'}
        cancelLabel="Batal"
        busy={editBusy}
        onClose={() => { if (!editBusy) setEditOpen(false); }}
        onConfirm={() => void submitEditMin()}
      >
        <label style={lbl}>
          <span>Minimum Stok (&gt;= 0)</span>
          <input type="number" min={0} step="any" value={editMin} onChange={(e) => setEditMin(e.target.value)} style={inputStyle} />
        </label>
        <label style={{ ...lbl, marginTop: 12 }}>
          <span>HPP Satuan (Rp)</span>
          <input type="number" min={0} step="any" value={editHpp} onChange={(e) => setEditHpp(e.target.value)} placeholder="0" style={inputStyle} />
        </label>
        <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--text-subtle)' }}>Perubahan min stok memengaruhi status AMAN/MENIPIS/HABIS; HPP satuan dipakai untuk perhitungan nilai rupiah stok.</p>
      </DialogModal>

      {/* Import CSV/XLSX */}
      <ImportModal
        open={importOpen}
        title="Import Data Stok"
        description="Upload CSV/XLSX untuk upsert master barang (kode_barang, nama_barang, satuan, kategori, stok_awal, min_stok, hpp_satuan)."
        templateName="template_import_stok"
        templateHeaders={['kode_barang', 'nama_barang', 'satuan', 'kategori', 'stok_awal', 'min_stok', 'hpp_satuan']}
        templateRows={[['SKU-001', 'Contoh Barang', 'PCS', 'Umum', 0, 5, 1000]]}
        onClose={() => setImportOpen(false)}
        onImport={async (rows) => {
          const res = await fetch(`/api/warehouse/${entity.toLowerCase()}/stock/import`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rows }),
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok || !json.ok) throw new Error(json.error || `Gagal import data stok (${res.status}).`);
          const s = json.summary || {};
          pushToast(s.failed > 0 ? 'warning' : 'success', `Import selesai: ${s.success || 0} berhasil, ${s.failed || 0} gagal.`);
          await onReload();
          return {
            success: Number(s.success) || 0,
            failed: Number(s.failed) || 0,
            errors: Array.isArray(json.errors) ? json.errors.map((e: any) => `Baris ${e.row} (${e.kodeBarang || '-'}): ${e.error}`) : [],
          };
        }}
      />

      {/* Set HPP Satuan (Bulk) */}
      <DialogModal
        open={hppOpen}
        title="Set HPP Satuan"
        description="Perbarui HPP satuan beberapa SKU sekaligus. Hanya SKU yang nilainya diubah yang akan disimpan."
        confirmLabel={hppBusy ? 'Menyimpan...' : 'Simpan Perubahan'}
        cancelLabel="Tutup"
        busy={hppBusy}
        confirmDisabled={hppBusy || hppChanges.length === 0 || hppInvalidCount > 0}
        onClose={() => { if (!hppBusy) setHppOpen(false); }}
        onConfirm={() => void submitHppBulk()}
        maxWidth={760}
      >
        {manager && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 12, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-subtle)', background: 'var(--surface-muted)' }}>
            <div style={{ fontSize: 11.5, color: 'var(--text-subtle)', fontWeight: 600 }}>
              Update massal HPP dari file CSV/XLSX?
            </div>
            <button
              type="button"
              className="wms-btn"
              style={{ minHeight: 34, padding: '6px 12px' }}
              onClick={() => { setHppOpen(false); setHppImportOpen(true); }}
            >
              Import HPP
            </button>
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 10 }}>
          <label style={{ ...lbl, flex: 1, minWidth: 220 }}>
            <span>Cari SKU / Nama Barang</span>
            <input value={hppQ} onChange={(e) => setHppQ(e.target.value)} placeholder="Cari kode / nama..." style={inputStyle} />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-muted)', paddingBottom: 10, cursor: 'pointer' }}>
            <input type="checkbox" checked={hppOnlyZero} onChange={(e) => setHppOnlyZero(e.target.checked)} />
            Hanya yang Rp 0
          </label>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 8, fontSize: 12 }}>
          <span style={{ color: 'var(--text-subtle)' }}>Menampilkan <strong style={{ color: 'var(--text-main)' }}>{hppFiltered.length}</strong> SKU</span>
          <span style={{ color: hppChanges.length > 0 ? 'var(--success)' : 'var(--text-subtle)', fontWeight: 700 }}>
            {hppChanges.length} perubahan{hppInvalidCount > 0 ? ` · ${hppInvalidCount} input tidak valid` : ''}
          </span>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ ...tableStyle, minWidth: 640 }}>
            <thead>
              <tr>
                <th style={th}>Kode</th>
                <th style={th}>Nama Barang</th>
                <th style={{ ...th, textAlign: 'right' }}>HPP Saat Ini (Rp)</th>
                <th style={{ ...th, textAlign: 'right', minWidth: 170 }}>HPP Baru (Rp)</th>
              </tr>
            </thead>
            <tbody>
              {hppFiltered.length === 0 ? (
                <tr><td style={td} colSpan={4}><span style={{ color: 'var(--text-subtle)' }}>Tidak ada SKU yang cocok.</span></td></tr>
              ) : hppFiltered.map((s) => {
                const orig = Number(s.hppSatuan ?? 0);
                const draft = hppDrafts[s.kodeBarang];
                const draftVal = draft === undefined || draft.trim() === '' ? null : Number(draft);
                const invalid = draft !== undefined && (draft.trim() === '' || !Number.isFinite(draftVal) || (draftVal as number) < 0);
                const changed = !invalid && draft !== undefined && draft.trim() !== '' && Math.round(((draftVal as number) + Number.EPSILON) * 100) / 100 !== Math.round((orig + Number.EPSILON) * 100) / 100;
                return (
                  <tr key={s.kodeBarang}>
                    <td style={{ ...td, fontWeight: 600, color: 'var(--text-main)' }}>{s.kodeBarang}</td>
                    <td style={{ ...td, color: 'var(--text-main)' }}>{s.namaBarang}</td>
                    <td style={{ ...numTd, color: orig > 0 ? 'var(--text-main)' : 'var(--text-subtle)' }}>{fmtRupiah(orig)}</td>
                    <td style={{ ...td, textAlign: 'right' }}>
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={draft ?? String(orig)}
                        onFocus={(e) => {
                          if (hppDrafts[s.kodeBarang] === undefined) {
                            setHppDrafts((prev) => ({ ...prev, [s.kodeBarang]: String(orig) }));
                          }
                          e.currentTarget.select();
                        }}
                        onChange={(e) => {
                          const v = e.target.value;
                          setHppDrafts((prev) => ({ ...prev, [s.kodeBarang]: v }));
                        }}
                        style={{
                          ...inputStyle,
                          width: 160,
                          textAlign: 'right',
                          marginLeft: 'auto',
                          borderColor: invalid ? '#FCA5A5' : changed ? '#86EFAC' : 'var(--border-strong)',
                          background: invalid ? '#FEF2F2' : changed ? '#F0FDF4' : 'var(--surface)',
                        }}
                        aria-label={`HPP baru untuk ${s.kodeBarang}`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p style={{ margin: '10px 0 0', fontSize: 11, color: 'var(--text-subtle)' }}>
          * Hanya baris yang diubah yang dikirim. Nilai HPP harus angka &gt;= 0.
        </p>
      </DialogModal>

      {/* Import HPP (CSV/XLSX) */}
      <HppImportModal
        open={hppImportOpen}
        entity={entity}
        stock={stock}
        onClose={() => setHppImportOpen(false)}
        onImported={() => onReload()}
        pushToast={pushToast}
      />
    </section>
  );
}

function Info({ label, value, accent }: { label: string; value: ReactNode; accent?: string }) {
  return (
    <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
      <div style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 13, color: accent || 'var(--text-main)', fontWeight: 700 }}>{value}</div>
    </div>
  );
}

const lbl: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 };
const numTd: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const menuBox: React.CSSProperties = { position: 'absolute', right: 0, top: 'calc(100% + 6px)', minWidth: 200, background: 'var(--surface)', border: '1px solid var(--border-subtle)', borderRadius: 10, boxShadow: '0 10px 24px rgba(15,23,42,0.10)', padding: 6, zIndex: 30 };
const menuItem: React.CSSProperties = { display: 'block', width: '100%', textAlign: 'left', padding: '9px 10px', border: 'none', background: 'transparent', borderRadius: 8, fontSize: 13, color: 'var(--text-muted)', cursor: 'pointer' };
