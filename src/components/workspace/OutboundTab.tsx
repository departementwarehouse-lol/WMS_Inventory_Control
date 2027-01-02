'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import TablePagination from '@/components/ui/TablePagination';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import type { OutboundCounts, OutboundItem, OutboundKpi, OutboundPagination, OutboundSyncWarnings, StockItem, WarehouseEntity, WorkspaceUser } from './types';
import { StatusPill, Field, buttonGhost, buttonPrimary, formGrid, inputStyle, panel, smallBtn, tableStyle, td, th, todayWitaIso } from './shared';
import ImportModal from './ImportModal';

type OutletOption = { kodeOutlet: string; namaOutlet: string; kotaKab: string | null; leadTimeHari: number | null };

type OutboundForm = { noDo: string; tanggalOrder: string; kodeOutlet: string; kodeBarang: string; qty: string; ekspedisi: string; catatan: string };
function makeEmptyForm(): OutboundForm {
  return { noDo: '', tanggalOrder: todayWitaIso(), kodeOutlet: '', kodeBarang: '', qty: '', ekspedisi: '', catatan: '' };
}

type DispatchModalState = { row: OutboundItem; noResi: string; tanggalDispatch: string; ekspedisi: string; buktiResiUrl: string; fileName: string; fileSize: number };
type DeliverModalState = { row: OutboundItem; tglAktualTiba: string };
type CancelModalState = { row: OutboundItem; reason: string };
type SyncOutletDetail = {
  rawOutlet: string;
  kodeOutlet: string;
  namaOutlet: string;
  kategori: string;
  leadTimeHari: number | null;
  isNewlyRegistered: boolean;
  updatedRows: number;
};
type SyncOutletsSummary = {
  scannedOutlets: number;
  newlyRegistered: number;
  alreadyInMaster: number;
  updatedOutboundRows: number;
  details: SyncOutletDetail[];
};

type DoGroup = {
  noDo: string;
  items: OutboundItem[];
  status: string;
  outlet: string;
  kodeOutlet: string;
  namaOutlet: string;
  itemCount: number;
  totalQty: number;
  tanggalOrder: string;
  tanggalKirim: string | null;
  targetTiba: string | null;
  tiba: string | null;
  leadTime: number | null;
  selisih: number | null;
  buktiResiUrl: string | null;
};

const MAX_BUKTI_BYTES = 1.5 * 1024 * 1024;
type OutboundCardView = 'picking' | 'dispatch' | 'shipment';
type OutboundView = 'menu' | OutboundCardView;
type OutboundKpiExt = OutboundKpi & {
  pickingTotalQty?: number;
  pickingOldestDays?: number;
  dispatchWithResi?: number;
  dispatchWithoutResi?: number;
  dispatchExpeditionCount?: number;
};

function PickingIcon({ size = 20 }: { size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  return <svg {...common}><path d="M3 7h11v8H3z" /><path d="M14 10h4l3 3v2h-7v-5Z" /><circle cx="8" cy="18" r="2" /><circle cx="18" cy="18" r="2" /></svg>;
}

function DispatchIcon({ size = 20 }: { size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  return <svg {...common}><path d="M3 12h13" /><path d="m12 7 5 5-5 5" /><path d="M20 5v14" /></svg>;
}

function ShipmentIcon({ size = 20 }: { size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  return <svg {...common}><path d="M3 7.5 12 4l9 3.5v9L12 20l-9-3.5z" /><path d="M3 7.5 12 11l9-3.5" /><path d="M12 11v9" /><path d="m8 15 2.5 2.5L17 11" /></svg>;
}

const OUTBOUND_CARDS = [
  {
    view: 'picking',
    title: 'Picking',
    status: 'PICKED',
    description: 'Data DO berstatus PICKED: siap dispatch, lengkapi resi, ekspedisi, dan bukti pengiriman.',
    countKey: 'PICKED',
    Icon: PickingIcon,
  },
  {
    view: 'dispatch',
    title: 'Dispatch',
    status: 'DISPATCHED',
    description: 'Data DO sudah dikirim (dalam perjalanan): pantau resi dan ekspedisi.',
    countKey: 'DISPATCHED',
    Icon: DispatchIcon,
  },
  {
    view: 'shipment',
    title: 'Shipment',
    status: 'DELIVERED',
    description: 'Data DO diterima customer: arsip bukti pengiriman selesai.',
    countKey: 'DELIVERED',
    Icon: ShipmentIcon,
  },
] as const;

function iconBoxStyle(color: string): React.CSSProperties {
  return {
    width: 38,
    height: 38,
    borderRadius: 10,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: `color-mix(in srgb, ${color} 10%, transparent)`,
    color,
    border: `1px solid color-mix(in srgb, ${color} 22%, transparent)`,
  };
}

const NEXT_MAP: Record<string, { status: string; label: string }> = {
  DRAFT: { status: 'PICKED', label: 'Pick' },
  PICKED: { status: 'DISPATCHED', label: 'Dispatch' },
  DISPATCHED: { status: 'DELIVERED', label: 'Deliver' },
};

function fmtNum(n: number) {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}
function addDaysIso(dateIso: string, days: number): string {
  const m = String(dateIso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '-';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}
function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export default function OutboundTab({
  entity, color, busy, rows, query, statusFilter, onQueryChange, onStatusChange, onSearch,
  postJson, pushToast, setBusy, onReload, stockOptions, outletOptions, onRefreshOutlets, user,
  kpi, counts, fromDate, toDate, onFromDateChange, onToDateChange, onResetDate, otdFilter, onOtdChange,
  pagination, onPageChange, syncWarnings, month, allDates,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  rows: OutboundItem[];
  query: string;
  statusFilter: string;
  onQueryChange: (v: string) => void;
  onStatusChange: (v: string) => void;
  onSearch: () => void;
  postJson: (url: string, method: string, body: any) => Promise<any>;
  pushToast: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  setBusy: (v: boolean) => void;
  onReload: () => Promise<void>;
  stockOptions: StockItem[];
  outletOptions: OutletOption[];
  onRefreshOutlets: () => Promise<void>;
  user: WorkspaceUser;
  kpi: OutboundKpi;
  counts: OutboundCounts;
  fromDate: string;
  toDate: string;
  onFromDateChange: (v: string) => void;
  onToDateChange: (v: string) => void;
  onResetDate: () => void;
  otdFilter: string;
  onOtdChange: (v: string) => void;
  pagination: OutboundPagination | null;
  onPageChange: (page: number) => void;
  syncWarnings?: OutboundSyncWarnings | null;
  month?: string;
  allDates?: boolean;
}) {
  const viewer = String(user?.role || '').toUpperCase() === 'VIEWER';
  const manager = ['SPV', 'SUPERVISOR', 'HOD'].includes(String(user?.role || '').toUpperCase());
  const entityLabel = entity === 'EPIC' ? 'CV. EPIC' : 'PT. GEA';
  const [view, setView] = useState<OutboundView>('menu');
  const [openCreate, setOpenCreate] = useState(false);
  const [form, setForm] = useState<OutboundForm>(makeEmptyForm);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [dispatchModal, setDispatchModal] = useState<DispatchModalState | null>(null);
  const [deliverModal, setDeliverModal] = useState<DeliverModalState | null>(null);
  const [cancelModal, setCancelModal] = useState<CancelModalState | null>(null);
  const [leadOpen, setLeadOpen] = useState(false);
  const [outboundImportOpen, setOutboundImportOpen] = useState(false);
  const [leadImportOpen, setLeadImportOpen] = useState(false);
  const [leadLoading, setLeadLoading] = useState(false);
  const [leadSaving, setLeadSaving] = useState(false);
  const [leadQ, setLeadQ] = useState('');
  const [bulkLead, setBulkLead] = useState('3');
  const [leadRows, setLeadRows] = useState<Array<{ kodeOutlet: string; namaOutlet: string; kotaKab: string | null; leadTimeHari: string; ekspedisiDefault: string }>>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [batchModal, setBatchModal] = useState<{ status: 'PICKED' | 'DISPATCHED' | 'DELIVERED'; tanggal: string } | null>(null);
  const [editDatesModal, setEditDatesModal] = useState<{ row: OutboundItem; ids: number[]; tanggalPick: string; tanggalDispatch: string; tglAktualTiba: string } | null>(null);
  const [selectAllMatching, setSelectAllMatching] = useState(false);
  const [selectAllMatchingCount, setSelectAllMatchingCount] = useState(0);
  const [dispatchDeliverModal, setDispatchDeliverModal] = useState<{
    tanggalDispatch: string;
    tglAktualTiba: string;
    useTargetTiba: boolean;
    ekspedisi: string;
    catatan: string;
  } | null>(null);
  const [targetDispatchModal, setTargetDispatchModal] = useState<{
    ekspedisi: string;
    catatan: string;
  } | null>(null);
  const selectAllMatchingRef = useRef(false);
  const [warningsModalOpen, setWarningsModalOpen] = useState(false);
  const [warningsTab, setWarningsTab] = useState<'changed' | 'missing'>('changed');
  const [syncingOutlets, setSyncingOutlets] = useState(false);
  const [syncOutletsResult, setSyncOutletsResult] = useState<SyncOutletsSummary | null>(null);

  const apiBase = `/api/warehouse/${entity.toLowerCase()}/outbound`;

  const skuOptions = useMemo<SearchableOption[]>(() => {
    return stockOptions.map((s) => ({
      value: s.kodeBarang,
      label: `${s.kodeBarang} — ${s.namaBarang}`,
      subLabel: `Stok Aktif: ${s.saldo} ${s.satuan || 'Pcs'}${s.status === 'HABIS' ? ' · HABIS' : s.status === 'MENIPIS' ? ' · MENIPIS' : ''}`,
      keywords: `${s.namaBarang} ${s.kodeBarang}`,
    }));
  }, [stockOptions]);

  const outletSelectOptions = useMemo<SearchableOption[]>(() => {
    return outletOptions.map((o) => {
      const wilayah = (o.kotaKab || '').trim();
      const sla = o.leadTimeHari != null ? `SLA ${o.leadTimeHari} Hari` : null;
      const sub = [wilayah ? `Wilayah ${wilayah}` : null, sla].filter(Boolean).join(' · ');
      return {
        value: o.kodeOutlet,
        label: `${o.kodeOutlet} — ${o.namaOutlet}`,
        subLabel: sub || undefined,
        keywords: `${o.namaOutlet} ${o.kodeOutlet} ${o.kotaKab || ''}`,
      };
    });
  }, [outletOptions]);

  const activeCard = view === 'menu' ? null : OUTBOUND_CARDS.find((card) => card.view === view) ?? null;
  const activeStatus = activeCard?.status ?? '';
  const visibleRows = useMemo(
    () => (activeStatus ? rows.filter((r) => String(r.status || '').trim().toUpperCase() === activeStatus) : []),
    [rows, activeStatus]
  );

  useEffect(() => {
    selectAllMatchingRef.current = selectAllMatching;
  }, [selectAllMatching]);

  useEffect(() => {
    setSelectedIds([]);
    setSelectAllMatching(false);
    setSelectAllMatchingCount(0);
  }, [query, statusFilter, fromDate, toDate, otdFilter, view]);

  useEffect(() => {
    // Pindah halaman: reset seleksi halaman (mode "semua hasil filter" tetap dipertahankan).
    if (!selectAllMatchingRef.current) setSelectedIds([]);
  }, [pagination?.page]);

  const groups = useMemo<DoGroup[]>(() => {
    const map = new Map<string, OutboundItem[]>();
    for (const r of visibleRows) {
      const list = map.get(r.noDo) ?? [];
      list.push(r);
      map.set(r.noDo, list);
    }
    return Array.from(map.entries()).map(([noDo, items]) => {
      const first = items[0];
      const leadTime = first.leadTimeHari === null || first.leadTimeHari === undefined ? null : Number(first.leadTimeHari);
      return {
        noDo,
        items,
        status: first.status,
        outlet: first.namaOutlet || first.kodeOutlet,
        kodeOutlet: first.kodeOutlet || '',
        namaOutlet: first.namaOutlet || '',
        itemCount: items.length,
        totalQty: items.reduce((a, it) => a + (Number(it.qty) || 0), 0),
        tanggalOrder: first.tanggalOrder,
        tanggalKirim: first.tanggalDispatch || first.tanggalPick || null,
        targetTiba: leadTime !== null ? addDaysIso(first.tanggalOrder, leadTime) : null,
        tiba: first.tglAktualTiba,
        leadTime,
        selisih: first.selisihHari === null || first.selisihHari === undefined ? null : Number(first.selisihHari),
        buktiResiUrl: first.buktiResiUrl || null,
      };
    });
  }, [visibleRows]);

  const pagedGroups = groups;
  const outboundPaginationInfo = pagination ?? { page: 1, pageSize: 10, totalGroups: groups.length, totalPages: 1 };
  const pageRowIds = useMemo(() => pagedGroups.flatMap((g) => g.items.map((it) => it.id)), [pagedGroups]);
  const allSelectedOnPage = pageRowIds.length > 0 && pageRowIds.every((id) => selectedIds.includes(id));
  const selectedCount = selectedIds.length;

  function toggleSelectId(id: number) {
    setSelectAllMatching(false);
    setSelectAllMatchingCount(0);
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }
  function toggleSelectGroup(g: DoGroup) {
    setSelectAllMatching(false);
    setSelectAllMatchingCount(0);
    const ids = g.items.map((it) => it.id);
    const hasAll = ids.every((id) => selectedIds.includes(id));
    setSelectedIds((prev) => hasAll ? prev.filter((id) => !ids.includes(id)) : Array.from(new Set([...prev, ...ids])));
  }
  function toggleSelectAll() {
    setSelectAllMatching(false);
    setSelectAllMatchingCount(0);
    setSelectedIds((prev) => allSelectedOnPage ? prev.filter((id) => !pageRowIds.includes(id)) : Array.from(new Set([...prev, ...pageRowIds])));
  }

  async function selectAllMatchingFilter() {
    if (!activeStatus) return;
    setBusy(true);
    try {
      const params = new URLSearchParams();
      params.set('status', activeStatus);
      params.set('idsOnly', 'true');
      if (fromDate) params.set('from', fromDate);
      if (toDate) params.set('to', toDate);
      if (query.trim()) params.set('q', query.trim());
      if (otdFilter && otdFilter !== 'ALL') params.set('otd', otdFilter);
      if (month) params.set('month', month);
      if (allDates) params.set('allDates', 'true');
      const res = await fetch(`${apiBase}?${params.toString()}`);
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || `Gagal mengambil daftar DO (${res.status}).`);
      const ids = Array.isArray(json.ids) ? json.ids.map((n: any) => Number(n)).filter((n: number) => Number.isFinite(n) && n > 0) : [];
      setSelectedIds(ids);
      setSelectAllMatching(true);
      setSelectAllMatchingCount(ids.length);
      if (ids.length === 0) pushToast('info', 'Tidak ada DO yang cocok dengan filter saat ini.');
      else pushToast('success', `${ids.length} baris DO (semua hasil filter ${activeStatus}) dipilih.`);
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal memilih semua DO.');
    } finally {
      setBusy(false);
    }
  }

  async function submitBatchStatus() {
    if (!batchModal || selectedIds.length === 0) return;
    setBusy(true);
    try {
      const json = await postJson(apiBase, 'PATCH', { action: 'batch_status', ids: selectedIds, status: batchModal.status, tanggal: batchModal.tanggal || undefined });
      pushToast('success', `Batch status ${batchModal.status}: ${json?.updatedCount ?? 0} baris diperbarui.`);
      setBatchModal(null);
      setSelectedIds([]);
      setSelectAllMatching(false);
      setSelectAllMatchingCount(0);
      await onReload();
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal batch update status DO.');
    } finally {
      setBusy(false);
    }
  }

  async function submitBatchDispatchDeliver() {
    if (!dispatchDeliverModal) return;
    if (selectedIds.length === 0 && !selectAllMatching) {
      pushToast('error', 'Pilih minimal 1 DO terlebih dahulu.');
      return;
    }
    setBusy(true);
    try {
      const payload: any = {
        action: 'batch_dispatch_deliver',
        tanggalDispatch: dispatchDeliverModal.tanggalDispatch || undefined,
        ekspedisi: dispatchDeliverModal.ekspedisi.trim() || undefined,
        catatan: dispatchDeliverModal.catatan.trim() || undefined,
      };
      // Kosong / mode Target Tiba = backend hitung Target Tiba (tanggalOrder + lead time master) per baris.
      if (!dispatchDeliverModal.useTargetTiba && dispatchDeliverModal.tglAktualTiba) {
        payload.tglAktualTiba = dispatchDeliverModal.tglAktualTiba;
      }
      if (selectAllMatching) {
        payload.allMatching = true;
        payload.statusFilter = activeStatus;
        payload.from = fromDate || undefined;
        payload.to = toDate || undefined;
        payload.q = query.trim() || undefined;
        payload.otd = otdFilter && otdFilter !== 'ALL' ? otdFilter : undefined;
        payload.month = month || undefined;
        payload.allDates = allDates === true ? true : undefined;
      } else {
        payload.ids = selectedIds;
      }

      const json = await postJson(apiBase, 'PATCH', payload);
      const skipped = Number(json?.skipped ?? 0);
      pushToast('success', `Dispatch & Delivery massal: ${json?.updatedCount ?? 0} baris diperbarui${skipped > 0 ? `, ${skipped} dilewati` : ''}.`);
      setDispatchDeliverModal(null);
      setSelectedIds([]);
      setSelectAllMatching(false);
      setSelectAllMatchingCount(0);
      await onReload();
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal memproses Dispatch & Delivery massal.');
    } finally {
      setBusy(false);
    }
  }

  async function submitTargetDispatchAll() {
    if (!targetDispatchModal || !activeStatus) return;
    setBusy(true);
    try {
      const payload: any = {
        action: 'batch_dispatch_deliver',
        mode: 'TARGET_TIBA',
        allMatching: true,
        statusFilter: activeStatus,
        from: fromDate || undefined,
        to: toDate || undefined,
        q: query.trim() || undefined,
        otd: otdFilter && otdFilter !== 'ALL' ? otdFilter : undefined,
        month: month || undefined,
        allDates: allDates === true ? true : undefined,
        ekspedisi: targetDispatchModal.ekspedisi.trim() || undefined,
        catatan: targetDispatchModal.catatan.trim() || undefined,
      };
      const json = await postJson(apiBase, 'PATCH', payload);
      const updated = Number(json?.updatedCount ?? 0);
      const skipped = Number(json?.skipped ?? 0);
      const details = Array.isArray(json?.skippedDetails) ? json.skippedDetails : [];
      const leadMissing = details.filter((d: any) => String(d?.reason || '') === 'LEAD_TIME_MISSING').length;
      if (skipped > 0) {
        pushToast(
          leadMissing > 0 ? 'warning' : 'success',
          `Dispatch Semua: ${updated} baris diperbarui, ${skipped} dilewati${leadMissing > 0 ? ` (${leadMissing} LEAD_TIME_MISSING)` : ''}.`
        );
      } else {
        pushToast('success', `Dispatch Semua: ${updated} baris diperbarui.`);
      }
      setTargetDispatchModal(null);
      setSelectedIds([]);
      setSelectAllMatching(false);
      setSelectAllMatchingCount(0);
      await onReload();
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal memproses Dispatch Semua (Sesuai Target Tiba).');
    } finally {
      setBusy(false);
    }
  }

  function openEditDates(row: OutboundItem, groupItems?: OutboundItem[]) {
    const ids = (groupItems && groupItems.length > 0 ? groupItems : [row]).map((x) => x.id);
    setEditDatesModal({
      row,
      ids,
      tanggalPick: row.tanggalPick || '',
      tanggalDispatch: row.tanggalDispatch || '',
      tglAktualTiba: row.tglAktualTiba || '',
    });
  }

  async function dismissSyncWarnings() {
    setBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { action: 'dismiss_sync_warnings' });
      pushToast('success', 'Peringatan sinkronisasi ditandai sudah direview.');
      setWarningsModalOpen(false);
      await onReload();
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal menandai peringatan sinkronisasi.');
    } finally {
      setBusy(false);
    }
  }

  function openSyncWarningsModal() {
    setWarningsTab((syncWarnings?.changedCount ?? 0) > 0 ? 'changed' : 'missing');
    setWarningsModalOpen(true);
  }

  async function syncOutletsToMaster() {
    if (!manager || syncingOutlets) return;
    setSyncingOutlets(true);
    try {
      const json = await postJson(apiBase, 'PATCH', { action: 'sync_outlets_to_master' });
      const result: SyncOutletsSummary = {
        scannedOutlets: Number(json?.scannedOutlets ?? 0),
        newlyRegistered: Number(json?.newlyRegistered ?? 0),
        alreadyInMaster: Number(json?.alreadyInMaster ?? 0),
        updatedOutboundRows: Number(json?.updatedOutboundRows ?? 0),
        details: Array.isArray(json?.details) ? json.details : [],
      };
      setSyncOutletsResult(result);
      pushToast(
        'success',
        `Sync outlet selesai: ${fmtNum(result.scannedOutlets)} dipindai, ${fmtNum(result.newlyRegistered)} baru terdaftar, ${fmtNum(result.updatedOutboundRows)} baris DO diperbarui.`
      );
      try {
        await Promise.all([onReload(), onRefreshOutlets()]);
      } catch {
        // kegagalan reload sudah ditangani masing-masing pemanggil
      }
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal sinkronisasi outlet ke master.');
    } finally {
      setSyncingOutlets(false);
    }
  }

  async function submitEditDates() {
    if (!editDatesModal) return;
    setBusy(true);
    try {
      for (const id of editDatesModal.ids) {
        await postJson(apiBase, 'PATCH', {
          action: 'update_dates',
          id,
          tanggalPick: editDatesModal.tanggalPick,
          tanggalDispatch: editDatesModal.tanggalDispatch,
          tglAktualTiba: editDatesModal.tglAktualTiba,
        });
      }
      pushToast('success', `Tanggal DO ${editDatesModal.row.noDo} diperbarui.`);
      setEditDatesModal(null);
      await onReload();
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal memperbarui tanggal DO.');
    } finally {
      setBusy(false);
    }
  }

  const kpiExt = kpi as OutboundKpiExt | null | undefined;
  const aktifFallback = (counts?.DRAFT ?? 0) + (counts?.PICKED ?? 0) + (counts?.DISPATCHED ?? 0);
  const kpiCards = view === 'picking'
    ? [
        { label: 'DO PICKED', value: fmtNum(counts?.PICKED ?? 0), accent: color, sub: 'No. DO unik siap dispatch' },
        { label: 'TOTAL QTY', value: fmtNum(kpiExt?.pickingTotalQty ?? 0), accent: '#0B419C', sub: 'Total unit pada status PICKED' },
        { label: 'USIA TERLAMA', value: `${fmtNum(kpiExt?.pickingOldestDays ?? 0)} hari`, accent: '#D97706', sub: 'Sejak tanggal pick / order' },
        { label: 'TOTAL AKTIF', value: fmtNum(kpiExt?.aktif ?? aktifFallback), accent: '#D97706', sub: 'DRAFT + PICKED + DISPATCHED' },
      ]
    : view === 'dispatch'
    ? [
        { label: 'DO DISPATCHED', value: fmtNum(counts?.DISPATCHED ?? 0), accent: color, sub: 'No. DO unik dalam perjalanan' },
        { label: 'SUDAH ADA RESI', value: fmtNum(kpiExt?.dispatchWithResi ?? 0), accent: 'var(--success)', sub: 'DO dengan No. Resi terisi' },
        { label: 'BELUM ADA RESI', value: fmtNum(kpiExt?.dispatchWithoutResi ?? 0), accent: '#D97706', sub: 'Perlu dilengkapi No. Resi' },
        { label: 'EKSPEDISI AKTIF', value: fmtNum(kpiExt?.dispatchExpeditionCount ?? 0), accent: '#0B419C', sub: 'Jumlah ekspedisi unik' },
      ]
    : [
        { label: 'DO DELIVERED', value: fmtNum(counts?.DELIVERED ?? kpiExt?.sudahTerkirim ?? 0), accent: color, sub: 'No. DO unik diterima customer' },
        { label: 'TEPAT WAKTU', value: fmtNum(kpiExt?.otdOnTime ?? 0), accent: 'var(--success)', sub: 'On-time sesuai lead time' },
        { label: 'TERLAMBAT', value: fmtNum(kpiExt?.otdDelay ?? 0), accent: '#D97706', sub: 'Delay melewati lead time' },
        { label: 'KPI OTD', value: `${kpiExt?.otdPercent ?? 0}%`, accent: '#0B419C', sub: `${kpiExt?.otdOnTime ?? 0} on-time · ${kpiExt?.otdDelay ?? 0} delay` },
      ];

  function openCard(card: (typeof OUTBOUND_CARDS)[number]) {
    setView(card.view);
    setSelectedIds([]);
    setSelectAllMatching(false);
    setSelectAllMatchingCount(0);
    if (otdFilter) onOtdChange('');
    onStatusChange(card.status);
    onPageChange(1);
  }

  function backToMenu() {
    setView('menu');
    setSelectedIds([]);
    setSelectAllMatching(false);
    setSelectAllMatchingCount(0);
    if (otdFilter) onOtdChange('');
  }

  const toggleExpand = (noDo: string) => setExpanded((prev) => ({ ...prev, [noDo]: !prev[noDo] }));

  async function submitOutbound(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const json = await postJson(apiBase, 'POST', { ...form, qty: Number(form.qty) });
      const warnings = Array.isArray(json?.warnings) ? json.warnings : [];
      if (warnings.length > 0) {
        pushToast('warning', `DO baru dibuat (DRAFT). ${warnings[0]?.message || 'Outlet belum terdaftar di master_outlet.'}`);
      } else {
        pushToast('success', 'DO baru berhasil dibuat (DRAFT).');
      }
      setForm(makeEmptyForm());
      setOpenCreate(false);
      await onReload();
    } catch (err: any) {
      pushToast('error', err.message || 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  async function advanceGroup(g: DoGroup) {
    const next = NEXT_MAP[String(g.status).toUpperCase()];
    if (!next) return;
    const row = g.items[0];
    if (next.status === 'DISPATCHED') {
      setDispatchModal({ row, noResi: row.noResi || '', tanggalDispatch: '', ekspedisi: row.ekspedisi || '', buktiResiUrl: row.buktiResiUrl || '', fileName: '', fileSize: 0 });
      return;
    }
    if (next.status === 'DELIVERED') {
      setDeliverModal({ row, tglAktualTiba: '' });
      return;
    }
    setBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { noDo: g.noDo, status: next.status });
      pushToast('success', `DO ${g.noDo} diperbarui ke ${next.status}.`);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setBusy(false); }
  }

  async function handleBuktiFile(file: File | null) {
    if (!file) return;
    if (!/^(image\/(png|jpe?g|webp)|application\/pdf)$/i.test(file.type || '')) {
      pushToast('error', 'Tipe file harus PDF, PNG, JPEG, atau WEBP.');
      return;
    }
    if (file.size > MAX_BUKTI_BYTES) {
      pushToast('error', 'Ukuran bukti resi maksimal 1.5 MB.');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setDispatchModal((prev) => (prev ? { ...prev, buktiResiUrl: dataUrl, fileName: file.name, fileSize: file.size } : prev));
    } catch {
      pushToast('error', 'Gagal membaca file bukti resi.');
    }
  }

  async function submitDispatchModal() {
    if (!dispatchModal) return;
    const bukti = dispatchModal.buktiResiUrl.trim();
    if (bukti && !/^https:\/\//i.test(bukti) && !/^data:(image\/(png|jpeg|jpg|webp)|application\/pdf);base64,/i.test(bukti)) {
      pushToast('error', 'Link bukti resi harus https:// atau file PDF/gambar.');
      return;
    }
    setBusy(true);
    try {
      await postJson(apiBase, 'PATCH', {
        noDo: dispatchModal.row.noDo,
        status: 'DISPATCHED',
        noResi: dispatchModal.noResi.trim() || undefined,
        ekspedisi: dispatchModal.ekspedisi.trim() || undefined,
        tanggalDispatch: dispatchModal.tanggalDispatch || undefined,
        buktiResiUrl: dispatchModal.buktiResiUrl.trim() || undefined,
      });
      pushToast('success', `DO ${dispatchModal.row.noDo} diperbarui ke DISPATCHED.`);
      setDispatchModal(null);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setBusy(false); }
  }

  async function submitDeliverModal() {
    if (!deliverModal) return;
    setBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { noDo: deliverModal.row.noDo, status: 'DELIVERED', tglAktualTiba: deliverModal.tglAktualTiba || undefined });
      pushToast('success', `DO ${deliverModal.row.noDo} diperbarui ke DELIVERED.`);
      setDeliverModal(null);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setBusy(false); }
  }

  async function submitCancelModal() {
    if (!cancelModal) return;
    setBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { noDo: cancelModal.row.noDo, status: 'CANCELLED', catatan: cancelModal.reason.trim() || undefined });
      pushToast('success', `DO ${cancelModal.row.noDo} dibatalkan.`);
      setCancelModal(null);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setBusy(false); }
  }

  const filteredLeadRows = useMemo(() => {
    const q = leadQ.trim().toLowerCase();
    if (!q) return leadRows;
    return leadRows.filter((r) => `${r.kodeOutlet} ${r.namaOutlet} ${r.kotaKab || ''}`.toLowerCase().includes(q));
  }, [leadRows, leadQ]);

  async function openLeadTime() {
    setLeadOpen(true);
    setLeadQ('');
    setLeadLoading(true);
    try {
      const res = await fetch('/api/master-outlet/lead-time', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || `Gagal memuat lead time (${res.status}).`);
      setLeadRows((json.rows ?? []).map((r: any) => ({
        kodeOutlet: String(r.kodeOutlet ?? ''),
        namaOutlet: String(r.namaOutlet ?? ''),
        kotaKab: r.kotaKab ?? null,
        leadTimeHari: r.leadTimeHari === null || r.leadTimeHari === undefined ? '' : String(r.leadTimeHari),
        ekspedisiDefault: String(r.ekspedisiDefault ?? ''),
      })));
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal memuat lead time outlet.');
      setLeadRows([]);
    } finally {
      setLeadLoading(false);
    }
  }

  function updateLeadRow(kodeOutlet: string, patch: Partial<{ leadTimeHari: string; ekspedisiDefault: string }>) {
    setLeadRows((prev) => prev.map((r) => (r.kodeOutlet === kodeOutlet ? { ...r, ...patch } : r)));
  }

  function applyBulkLead() {
    const val = bulkLead.trim();
    const n = Number(val);
    if (val === '' || !Number.isInteger(n) || n < 0 || n > 90) {
      pushToast('error', 'Lead time default harus bilangan bulat 0-90.');
      return;
    }
    setLeadRows((prev) => prev.map((r) => (r.leadTimeHari === '' ? { ...r, leadTimeHari: val } : r)));
  }

  async function saveLeadTimes() {
    if (!manager || leadSaving) return;
    const items = leadRows
      .filter((r) => r.leadTimeHari !== '')
      .map((r) => ({
        kodeOutlet: r.kodeOutlet,
        namaOutlet: r.namaOutlet || undefined,
        kotaKab: r.kotaKab || undefined,
        leadTimeHari: Number(r.leadTimeHari),
        ekspedisiDefault: r.ekspedisiDefault.trim() || undefined,
      }));
    for (const it of items) {
      if (!Number.isInteger(it.leadTimeHari) || it.leadTimeHari < 0 || it.leadTimeHari > 90) {
        pushToast('error', `Lead time ${it.kodeOutlet} harus bilangan bulat 0-90.`);
        return;
      }
    }
    if (items.length === 0) {
      pushToast('error', 'Belum ada lead time untuk disimpan.');
      return;
    }
    setLeadSaving(true);
    try {
      const res = await fetch('/api/master-outlet/lead-time', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) throw new Error(json?.error || `Gagal menyimpan lead time (${res.status}).`);
      pushToast('success', `Lead time ${json.saved ?? items.length} outlet berhasil disimpan.`);
      await onRefreshOutlets();
      await onReload();
      setLeadOpen(false);
    } catch (e) {
      pushToast('error', e instanceof Error ? e.message : 'Gagal menyimpan lead time outlet.');
    } finally {
      setLeadSaving(false);
    }
  }

  const showSyncWarnings = manager && !!syncWarnings
    && ((syncWarnings.changedCount ?? 0) > 0 || (syncWarnings.missingCount ?? 0) > 0);
  const changedWarnings = syncWarnings?.changed ?? [];
  const missingWarnings = syncWarnings?.missingInSheet ?? [];
  const syncedAtLabel = syncWarnings?.syncedAt && Number.isFinite(Date.parse(syncWarnings.syncedAt))
    ? new Date(syncWarnings.syncedAt).toLocaleString('id-ID')
    : null;

  return (
    <section style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        {view !== 'menu' && (
          <button type="button" style={buttonGhost} onClick={backToMenu}>← Kembali</button>
        )}
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)' }}>
          Outbound DO{activeCard ? ` / ${activeCard.title}` : ''}
        </div>
        <span style={{ fontSize: 10, fontWeight: 800, color, background: 'var(--surface-muted)', border: '1px solid var(--brand-border)', borderRadius: 999, padding: '2px 8px' }}>{entityLabel}</span>
        {busy ? <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>Memuat…</span> : null}
      </div>

      {showSyncWarnings && syncWarnings && (
        <div
          role="alert"
          style={{
            display: 'flex',
            gap: 12,
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 12,
            padding: '12px 14px',
            borderRadius: 10,
            border: '1px solid #F59E0B',
            background: '#FEF3C7',
            color: '#92400E',
          }}
        >
          <div style={{ minWidth: 0, flex: '1 1 320px' }}>
            <div style={{ fontSize: 13, fontWeight: 800 }}>Peringatan Sinkronisasi Outbound</div>
            <div style={{ fontSize: 12, marginTop: 2 }}>
              Sinkronisasi terakhir mendeteksi <b>{fmtNum(syncWarnings.changedCount ?? 0)}</b> baris berubah &amp; <b>{fmtNum(syncWarnings.missingCount ?? 0)}</b> baris hilang di GSheet.
            </div>
            {syncedAtLabel ? (
              <div style={{ fontSize: 11, marginTop: 2, opacity: 0.85 }}>Terakhir sync: {syncedAtLabel}</div>
            ) : null}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="wms-btn"
              style={{ minHeight: 32, padding: '6px 12px', borderColor: '#D97706', color: '#92400E', background: '#FFFBEB' }}
              onClick={openSyncWarningsModal}
              disabled={busy}
            >
              Lihat Detail
            </button>
            <button
              type="button"
              className="wms-btn"
              style={{ minHeight: 32, padding: '6px 12px', borderColor: '#92400E', color: '#FFFFFF', background: '#B45309' }}
              onClick={() => void dismissSyncWarnings()}
              disabled={busy}
            >
              Tandai Sudah Direview
            </button>
          </div>
        </div>
      )}

      {view === 'menu' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
          {OUTBOUND_CARDS.map((card) => {
            const cardCount = counts?.[card.countKey]
              ?? rows.filter((r) => String(r.status || '').trim().toUpperCase() === card.status).length;
            return (
              <button
                key={card.view}
                type="button"
                onClick={() => openCard(card)}
                style={{ ...panel, textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 8, alignContent: 'start', border: '1px solid rgba(226,232,240,0.9)' }}
              >
                <span style={iconBoxStyle(color)}><card.Icon size={20} /></span>
                <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{card.title}</div>
                <div style={{ fontSize: 11, color: 'var(--text-subtle)', lineHeight: 1.5 }}>
                  {card.description}
                </div>
                <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-subtle)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  {fmtNum(cardCount)} DO {card.status}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {view !== 'menu' && (
        <>
      <div style={{ ...panel, padding: '12px 16px', marginBottom: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
          {kpiCards.map((card) => (
            <SmallKpiCard key={card.label} label={card.label} value={card.value} accent={card.accent} sub={card.sub} />
          ))}
        </div>
      </div>

      <div style={panel}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', flex: 1 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, flex: 1, minWidth: 220, maxWidth: 360 }}>
              Pencarian
              <input style={inputStyle} placeholder="Cari Kode/Nama Outlet, No DO, SKU..." value={query} onChange={(e) => { setSelectedIds([]); onQueryChange(e.target.value); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); setSelectedIds([]); onSearch(); } }} />
            </label>
            <label style={filterLabel}>
              Dari
              <input style={{ ...inputStyle, width: 145 }} type="date" value={fromDate} onChange={(e) => { setSelectedIds([]); onFromDateChange(e.target.value); }} />
            </label>
            <label style={filterLabel}>
              Sampai
              <input style={{ ...inputStyle, width: 145 }} type="date" value={toDate} onChange={(e) => { setSelectedIds([]); onToDateChange(e.target.value); }} />
            </label>
            {view === 'shipment' && (
              <label style={filterLabel}>
                OTD
                <select
                  style={{ ...inputStyle, width: 140 }}
                  value={otdFilter || ''}
                  onChange={(e) => { setSelectedIds([]); onOtdChange(e.target.value); }}
                >
                  <option value="">Semua</option>
                  <option value="ON_TIME">On Time</option>
                  <option value="DELAY">Delay</option>
                </select>
              </label>
            )}
            <button style={buttonGhost} onClick={() => { setSelectedIds([]); onSearch(); }} disabled={busy} type="button">Cari</button>
            <button style={buttonGhost} onClick={() => { setSelectedIds([]); onResetDate(); }} disabled={busy} type="button">Semua</button>
          </div>
          {!viewer && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button style={buttonGhost} onClick={() => void openLeadTime()} disabled={busy} type="button">Atur Lead Time Outlet</button>
              <button style={buttonGhost} onClick={() => setOutboundImportOpen(true)} disabled={busy} type="button">Import Outbound</button>
              {manager && (
                <button
                  style={buttonGhost}
                  onClick={() => void syncOutletsToMaster()}
                  disabled={busy || syncingOutlets}
                  type="button"
                  title="Backfill outlet dari outbound_log ke master_outlet & lead_time_outlet, lalu kanonikalisasi kode/nama outlet di outbound_log"
                >
                  {syncingOutlets ? 'Menyinkronkan...' : 'Sync Outlet ke Master'}
                </button>
              )}
              <button style={buttonPrimary(color)} onClick={() => setOpenCreate(true)} disabled={busy} type="button">+ Buat Picking Order</button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', fontSize: 12, color: 'var(--text-subtle)', marginBottom: 8 }}>
          <span><b style={{ color: 'var(--text-main)' }}>{outboundPaginationInfo.totalGroups}</b> order</span>
          <span>Menampilkan halaman <b style={{ color: 'var(--text-main)' }}>{outboundPaginationInfo.page}</b> dari <b style={{ color: 'var(--text-main)' }}>{outboundPaginationInfo.totalPages}</b> · Total {outboundPaginationInfo.totalGroups} No DO</span>
        </div>

        {!viewer && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10, padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
            <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 700 }}>Batch Update Status:</span>
            <button type="button" className="wms-btn" style={{ minHeight: 32, padding: '6px 10px' }} disabled={busy || selectedCount === 0} onClick={() => setBatchModal({ status: 'PICKED', tanggal: todayWitaIso() })}>PICKED</button>
            <button type="button" className="wms-btn" style={{ minHeight: 32, padding: '6px 10px' }} disabled={busy || selectedCount === 0} onClick={() => setBatchModal({ status: 'DISPATCHED', tanggal: todayWitaIso() })}>DISPATCHED</button>
            <button type="button" className="wms-btn" style={{ minHeight: 32, padding: '6px 10px' }} disabled={busy || selectedCount === 0} onClick={() => setBatchModal({ status: 'DELIVERED', tanggal: todayWitaIso() })}>DELIVERED</button>
            <button type="button" style={{ ...buttonGhost, minHeight: 32, padding: '6px 10px' }} disabled={busy || outboundPaginationInfo.totalGroups === 0} onClick={() => void selectAllMatchingFilter()}>Pilih Semua DO (Hasil Filter)</button>
            {manager && (
              <>
                <button
                  type="button"
                  className="wms-btn"
                  style={{ minHeight: 32, padding: '6px 10px', borderColor: 'color-mix(in srgb, #0B419C 30%, transparent)', color: '#0B419C', background: 'rgba(11,65,156,0.06)' }}
                  disabled={busy || selectedCount === 0}
                  onClick={() => setDispatchDeliverModal({ tanggalDispatch: todayWitaIso(), tglAktualTiba: '', useTargetTiba: true, ekspedisi: '', catatan: '' })}
                >
                  Proses Dispatch &amp; Delivery
                </button>
                {(activeStatus === 'PICKED' || activeStatus === 'DISPATCHED') && (
                  <button
                    type="button"
                    className="wms-btn"
                    style={{ minHeight: 32, padding: '6px 10px', borderColor: 'color-mix(in srgb, var(--success) 35%, transparent)', color: 'var(--success)', background: 'rgba(16,185,129,0.08)' }}
                    disabled={busy || outboundPaginationInfo.totalGroups === 0}
                    onClick={() => setTargetDispatchModal({ ekspedisi: '', catatan: '' })}
                  >
                    Dispatch Semua (Sesuai Target Tiba)
                  </button>
                )}
              </>
            )}
            <span style={{ fontSize: 12, color: 'var(--text-subtle)' }}>
              {selectAllMatching
                ? `${selectedCount} baris dipilih (semua hasil filter)`
                : selectedCount > 0
                  ? `${selectedCount} baris dipilih`
                  : 'Pilih baris/DO untuk aksi batch.'}
            </span>
            {(selectedCount > 0 || selectAllMatching) && <button type="button" style={{ ...buttonGhost, minHeight: 32, padding: '6px 10px' }} onClick={() => { setSelectedIds([]); setSelectAllMatching(false); setSelectAllMatchingCount(0); }}>Bersihkan</button>}
          </div>
        )}

        <div style={{ overflowX: 'auto' }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                {!viewer && <th style={{ ...th, width: 40, textAlign: 'center' }}><input type="checkbox" checked={allSelectedOnPage} onChange={toggleSelectAll} aria-label="Pilih semua" /></th>}
                <th style={th}>No DO / Tujuan</th>
                <th style={th}>Barang</th>
                <th style={{ ...th, textAlign: 'right' }}>Qty</th>
                <th style={th}>Jadwal &amp; Lead Time</th>
                <th style={th}>OTD</th>
                <th style={th}>Status Kirim</th>
                <th style={th}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {pagedGroups.length === 0 ? (
                <tr><td style={td} colSpan={viewer ? 7 : 8}><span style={{ color: 'var(--text-subtle)' }}>Belum ada data outbound.</span></td></tr>
              ) : pagedGroups.map((g) => {
                const statusUpper = String(g.status || '').toUpperCase();
                const next = NEXT_MAP[statusUpper];
                const canCancel = ['DRAFT', 'PICKED', 'DISPATCHED'].includes(statusUpper);
                const showResi = !!g.buktiResiUrl && ['DISPATCHED', 'DELIVERED'].includes(statusUpper);
                return (
                  <Fragment key={g.noDo}>
                    <tr>
                      {!viewer && (
                        <td style={{ ...td, textAlign: 'center' }}>
                          <input type="checkbox" checked={g.items.length > 0 && g.items.every((it) => selectedIds.includes(it.id))} onChange={() => toggleSelectGroup(g)} aria-label={`Pilih ${g.noDo}`} />
                        </td>
                      )}
                      <td style={td}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                          <button type="button" onClick={() => toggleExpand(g.noDo)} style={{ border: '1px solid var(--border-subtle)', background: 'var(--surface)', borderRadius: 6, width: 24, height: 24, cursor: 'pointer', color: 'var(--text-muted)', lineHeight: 1 }}>
                            {expanded[g.noDo] ? '▾' : '▸'}
                          </button>
                          <div>
                            <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>{g.noDo}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 2 }}>
                              {g.kodeOutlet ? (
                                <span style={{ fontWeight: 700, color: 'var(--text-main)', background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', borderRadius: 4, padding: '1px 5px' }}>
                                  {g.kodeOutlet}
                                </span>
                              ) : null}
                              {g.kodeOutlet && g.namaOutlet ? ' — ' : ''}
                              {g.namaOutlet || (!g.kodeOutlet ? g.outlet : '')}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td style={{ ...td, whiteSpace: 'normal', minWidth: 170 }}>
                        <div style={{ fontWeight: 600 }}>{g.itemCount} Item SKU • Total {fmtNum(g.totalQty)} pcs</div>
                      </td>
                      <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(g.totalQty)}</td>
                      <td style={{ ...td, whiteSpace: 'normal', minWidth: 200 }}>
                        <div style={{ display: 'grid', gap: 2, fontSize: 12 }}>
                          <div>Tgl Kirim: <b>{g.tanggalKirim || '-'}</b></div>
                          <div>Target Tiba: <b>{g.targetTiba || '-'}</b></div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                            <span style={schedulePill}>Lead time: {g.leadTime ?? '-'} hari</span>
                            <span style={schedulePill}>Tiba: {g.tiba || '-'}</span>
                          </div>
                        </div>
                      </td>
                      <td style={td}>
                        {statusUpper === 'DELIVERED' && g.selisih !== null ? (
                          g.selisih <= 0
                            ? <span style={otdOnTime}>On-Time</span>
                            : <span style={otdDelay}>Delay +{g.selisih} hari</span>
                        ) : <span style={{ color: 'var(--text-subtle)' }}>-</span>}
                      </td>
                      <td style={td}><StatusPill status={g.status} /></td>
                      <td style={td}>
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                          {!viewer && next ? <button style={smallBtn(color)} onClick={() => void advanceGroup(g)} disabled={busy} type="button">{next.label}</button> : null}
                          {!viewer && canCancel ? <button style={{ ...smallBtn('var(--danger)'), color: 'var(--danger)' }} onClick={() => setCancelModal({ row: g.items[0], reason: '' })} disabled={busy} type="button">Batal</button> : null}
                          {!viewer ? <button style={smallBtn('var(--text-muted)')} onClick={() => openEditDates(g.items[0], g.items)} disabled={busy} type="button">Edit Tanggal</button> : null}
                          {showResi ? (
                            <a href={g.buktiResiUrl as string} target="_blank" rel="noreferrer" style={{ display: 'inline-flex', alignItems: 'center', padding: '6px 10px', borderRadius: 8, border: '1px solid var(--brand-border)', background: 'var(--brand-soft)', color: '#0B419C', fontSize: 12, fontWeight: 700, textDecoration: 'none', minHeight: 32 }}>
                              Lihat Resi
                            </a>
                          ) : null}
                          {viewer && !showResi ? <span style={{ color: 'var(--text-subtle)', fontSize: 12 }}>-</span> : null}
                        </div>
                      </td>
                    </tr>
                    {expanded[g.noDo] && g.items.length > 0 ? (
                      <tr>
                        <td colSpan={viewer ? 7 : 8} style={{ ...td, background: 'var(--surface-muted)', whiteSpace: 'normal' }}>
                          <div style={{ display: 'grid', gap: 6 }}>
                            {g.items.map((it) => (
                              <div key={it.id} style={{ display: 'grid', gridTemplateColumns: 'minmax(190px, 2fr) minmax(180px, 3fr) 90px 110px', gap: 10, alignItems: 'center', padding: '6px 8px', background: 'var(--surface)', borderRadius: 8, border: '1px solid var(--border-subtle)', fontSize: 12 }}>
                                <span>
                                  <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>{it.kodeBarang}</span>
                                  <span style={{ display: 'block', fontSize: 11, color: 'var(--text-subtle)', marginTop: 2 }}>
                                    {it.kodeOutlet ? <b style={{ color: 'var(--text-main)' }}>{it.kodeOutlet}</b> : null}
                                    {it.kodeOutlet && it.namaOutlet ? ' — ' : ''}
                                    {it.namaOutlet || (!it.kodeOutlet ? '-' : '')}
                                  </span>
                                </span>
                                <span style={{ color: 'var(--text-muted)' }}>{it.namaBarang || '-'}</span>
                                <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(Number(it.qty))}</span>
                                <span><StatusPill status={it.status} /></span>
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <TablePagination total={outboundPaginationInfo.totalGroups} page={outboundPaginationInfo.page} pageSize={outboundPaginationInfo.pageSize} onPageChange={(page) => { if (!selectAllMatching) setSelectedIds([]); onPageChange(page); }} />
      </div>

      <DialogModal open={openCreate} title="Buat DO Baru" description="Buat delivery order baru (status awal DRAFT)." onClose={() => { if (!busy) setOpenCreate(false); }} confirmLabel="Simpan DO" cancelLabel="Batal" onConfirm={() => { const formEl = document.getElementById('outbound-form') as HTMLFormElement | null; formEl?.requestSubmit(); }} busy={busy}>
        <form id="outbound-form" onSubmit={submitOutbound} style={formGrid}>
          <Field label="No. DO"><input style={inputStyle} value={form.noDo} onChange={(e) => setForm({ ...form, noDo: e.target.value })} required /></Field>
          <Field label="Tanggal Order"><input style={inputStyle} type="date" value={form.tanggalOrder} onChange={(e) => setForm({ ...form, tanggalOrder: e.target.value })} /></Field>
          <Field label="Outlet (Kode / Nama)">
            <SearchableSelect value={form.kodeOutlet} onChange={(v) => setForm((prev) => ({ ...prev, kodeOutlet: v }))} options={outletSelectOptions} placeholder="Cari kode / nama / wilayah outlet..." required />
          </Field>
          <Field label="Kode Barang">
            <SearchableSelect value={form.kodeBarang} onChange={(v) => setForm((prev) => ({ ...prev, kodeBarang: v }))} options={skuOptions} placeholder="Cari kode / nama barang..." required />
          </Field>
          <Field label="Qty"><input style={inputStyle} type="number" step="any" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} required /></Field>
          <Field label="Ekspedisi (opsional)"><input style={inputStyle} value={form.ekspedisi} onChange={(e) => setForm({ ...form, ekspedisi: e.target.value })} /></Field>
        </form>
        <p style={{ margin: '10px 0 0', fontSize: 12, color: 'var(--text-subtle)' }}>Stok divalidasi sebelum simpan. Nama outlet &amp; lead time diambil otomatis dari DB_MASTER (jika tersedia).</p>
      </DialogModal>

      <DialogModal
        open={!!dispatchModal}
        title="Dispatch DO"
        description={dispatchModal ? `Konfirmasi dispatch untuk ${dispatchModal.row.noDo}. Resi & bukti bersifat opsional.` : undefined}
        confirmLabel="Simpan Dispatch"
        onClose={() => !busy && setDispatchModal(null)}
        onConfirm={() => void submitDispatchModal()}
        busy={busy}
        maxWidth={620}
      >
        {dispatchModal && (
          <div style={{ display: 'grid', gap: 12 }}>
            <label className="wms-field-label">Tanggal Dispatch<input className="wms-input" type="date" value={dispatchModal.tanggalDispatch} onChange={(e) => setDispatchModal({ ...dispatchModal, tanggalDispatch: e.target.value })} /><span className="wms-field-hint">Kosongkan untuk memakai tanggal hari ini (WITA).</span></label>
            <label className="wms-field-label">Ekspedisi<input className="wms-input" value={dispatchModal.ekspedisi} onChange={(e) => setDispatchModal({ ...dispatchModal, ekspedisi: e.target.value })} placeholder="Contoh: JNE / J&T" /></label>
            <label className="wms-field-label">No Resi<input className="wms-input" value={dispatchModal.noResi} onChange={(e) => setDispatchModal({ ...dispatchModal, noResi: e.target.value })} placeholder="Contoh: JNE123456789" /></label>
            <label className="wms-field-label">
              Upload Bukti Resi (PDF / Gambar, opsional, maks 1.5 MB)
              <input className="wms-input" type="file" accept=".pdf,image/png,image/jpeg,image/webp" onChange={(e) => void handleBuktiFile(e.target.files?.[0] ?? null)} />
            </label>
            {dispatchModal.fileName ? (
              <div style={{ fontSize: 11, color: 'var(--success)', fontWeight: 600 }}>
                File terpilih: {dispatchModal.fileName} ({Math.max(1, Math.round(dispatchModal.fileSize / 1024))} KB)
              </div>
            ) : null}
            <label className="wms-field-label">
              Atau Link Manual
              <input
                className="wms-input"
                value={dispatchModal.buktiResiUrl.startsWith('data:') ? '' : dispatchModal.buktiResiUrl}
                onChange={(e) => setDispatchModal({ ...dispatchModal, buktiResiUrl: e.target.value, fileName: '', fileSize: 0 })}
                placeholder="https://drive.google.com/..."
              />
            </label>
            {dispatchModal.buktiResiUrl ? (
              <div style={{ fontSize: 11, color: 'var(--success)', wordBreak: 'break-all' }}>
                Bukti siap disimpan: {dispatchModal.buktiResiUrl.startsWith('data:') ? 'file terunggah (data URL)' : dispatchModal.buktiResiUrl}
              </div>
            ) : null}
          </div>
        )}
      </DialogModal>

      <DialogModal open={!!deliverModal} title="Konfirmasi DO Delivered" description={deliverModal ? `Set status DELIVERED untuk ${deliverModal.row.noDo}.` : undefined} confirmLabel="Simpan Delivered" onClose={() => !busy && setDeliverModal(null)} onConfirm={() => void submitDeliverModal()} busy={busy}>
        {deliverModal && (
          <div style={{ display: 'grid', gap: 12 }}>
            <label className="wms-field-label">Tanggal Aktual Tiba<input className="wms-input" type="date" value={deliverModal.tglAktualTiba} onChange={(e) => setDeliverModal({ ...deliverModal, tglAktualTiba: e.target.value })} /><span className="wms-field-hint">Kosongkan untuk memakai tanggal hari ini (WITA). Selisih hari dihitung otomatis.</span></label>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={!!cancelModal}
        title="Batalkan DO"
        description={cancelModal ? `Batalkan ${cancelModal.row.noDo}? Status DO akan menjadi CANCELLED.` : undefined}
        confirmLabel="Batalkan DO"
        onClose={() => !busy && setCancelModal(null)}
        onConfirm={() => void submitCancelModal()}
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

      <DialogModal
        open={leadOpen}
        title="Atur Lead Time Outlet"
        description="Lead time (SLA) dipakai otomatis saat membuat DO baru. Data tersimpan di DB_MASTER."
        cancelLabel="Tutup"
        onClose={() => { if (!leadSaving) setLeadOpen(false); }}
        onConfirm={manager ? () => void saveLeadTimes() : undefined}
        confirmLabel={leadSaving ? 'Menyimpan...' : 'Simpan Lead Time'}
        busy={leadSaving}
        maxWidth={900}
      >
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={{ ...filterLabel, flex: 1, minWidth: 220 }}>
              Cari outlet
              <input style={inputStyle} value={leadQ} onChange={(e) => setLeadQ(e.target.value)} placeholder="Cari kode / nama outlet..." />
            </label>
            {manager && (
              <>
                <label style={filterLabel}>
                  Isi Default Massal
                  <input style={{ ...inputStyle, width: 120 }} type="number" min={0} max={90} step={1} value={bulkLead} onChange={(e) => setBulkLead(e.target.value)} />
                </label>
                <button type="button" style={buttonGhost} onClick={applyBulkLead} disabled={leadLoading}>Isi ke yang kosong</button>
                <button type="button" style={buttonGhost} onClick={() => setLeadImportOpen(true)} disabled={leadLoading}>Import Lead Time</button>
              </>
            )}
          </div>

          <div style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 10 }}>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={th}>Kode Outlet</th>
                  <th style={th}>Nama Outlet</th>
                  <th style={th}>Kota/Kab</th>
                  <th style={th}>Lead Time (Hari)</th>
                  <th style={th}>Ekspedisi Default</th>
                </tr>
              </thead>
              <tbody>
                {leadLoading ? (
                  <tr><td style={td} colSpan={5}><span style={{ color: 'var(--text-subtle)' }}>Memuat outlet...</span></td></tr>
                ) : filteredLeadRows.length === 0 ? (
                  <tr><td style={td} colSpan={5}><span style={{ color: 'var(--text-subtle)' }}>Tidak ada outlet.</span></td></tr>
                ) : filteredLeadRows.map((r) => (
                  <tr key={r.kodeOutlet}>
                    <td style={{ ...td, fontWeight: 600 }}>{r.kodeOutlet}</td>
                    <td style={td}>{r.namaOutlet || '-'}</td>
                    <td style={td}>{r.kotaKab || '-'}</td>
                    <td style={td}>
                      <input style={{ ...inputStyle, width: 110 }} type="number" min={0} max={90} step={1} value={r.leadTimeHari} disabled={!manager} onChange={(e) => updateLeadRow(r.kodeOutlet, { leadTimeHari: e.target.value })} placeholder="-" />
                    </td>
                    <td style={td}>
                      <input style={{ ...inputStyle, minWidth: 160 }} value={r.ekspedisiDefault} disabled={!manager} onChange={(e) => updateLeadRow(r.kodeOutlet, { ekspedisiDefault: e.target.value })} placeholder="Contoh: JNE" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
            {filteredLeadRows.length} outlet ditampilkan. Kosongkan lead time bila outlet belum memiliki SLA.
          </div>
        </div>
      </DialogModal>

      <ImportModal
        open={outboundImportOpen}
        title="Import Outbound DO"
        description="Upload CSV/XLSX DO. Baris dibuat dengan status awal DRAFT."
        templateName="template_import_outbound"
        templateHeaders={['tanggal', 'no_do', 'outlet', 'ekspedisi', 'kode_barang', 'qty', 'catatan']}
        templateRows={[[todayWitaIso(), 'DO-001', 'OUTLET-001', 'JNE', 'SKU-001', 10, 'Contoh']]}
        onClose={() => setOutboundImportOpen(false)}
        onImport={async (rows) => {
          const json = await postJson(`/api/warehouse/${entity.toLowerCase()}/outbound/import`, 'POST', { rows });
          const s = json.summary ?? {};
          const warnings = Array.isArray(json.warnings)
            ? json.warnings.map((w: any) => `Peringatan (${w.outlet || w.kodeOutlet || '-'}): ${w.message || 'Outlet belum terdaftar di master_outlet.'}`)
            : [];
          if (s.failed > 0) {
            pushToast('warning', `Import outbound: ${s.success || 0} berhasil, ${s.failed || 0} gagal${warnings.length > 0 ? `, ${warnings.length} peringatan outlet` : ''}.`);
          } else if (warnings.length > 0) {
            pushToast('warning', `Import outbound: ${s.success || 0} berhasil, ${warnings.length} outlet belum terdaftar di master_outlet.`);
          } else {
            pushToast('success', `Import outbound: ${s.success || 0} berhasil, ${s.failed || 0} gagal.`);
          }
          await onReload();
          return {
            success: Number(s.success) || 0,
            failed: Number(s.failed) || 0,
            errors: Array.isArray(json.errors) ? json.errors.map((e: any) => `Baris ${e.row} (${e.noDo || '-'}): ${e.error}`) : [],
            warnings,
          };
        }}
      />

      <DialogModal
        open={!!dispatchDeliverModal}
        title="Proses Dispatch & Delivery (SPV/HOD)"
        description={dispatchDeliverModal ? `Proses ${selectedCount} baris terpilih langsung menjadi DISPATCH lalu DELIVERED. Lead time & Target Tiba dihitung ulang dari Master Lead Time.` : undefined}
        onClose={() => { if (!busy) setDispatchDeliverModal(null); }}
        confirmLabel={busy ? 'Memproses...' : 'Proses Sekarang'}
        cancelLabel="Batal"
        onConfirm={() => void submitBatchDispatchDeliver()}
        busy={busy}
        maxWidth={560}
      >
        {dispatchDeliverModal && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>
              {selectAllMatching ? `Mode: semua hasil filter (${selectedCount} baris).` : `${selectedCount} baris dipilih.`} Status yang diproses: <b style={{ color: 'var(--text-main)' }}>PICKED / DISPATCHED</b> (status lain dilewati).
            </div>
            <label style={filterLabel}>
              Tanggal Dispatch
              <input style={inputStyle} type="date" value={dispatchDeliverModal.tanggalDispatch} onChange={(e) => setDispatchDeliverModal({ ...dispatchDeliverModal, tanggalDispatch: e.target.value })} />
              <span style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 500 }}>Kosongkan untuk memakai tanggal hari ini (WITA). Dispatch yang sudah terisi tidak ditimpa.</span>
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', fontSize: 12, color: 'var(--text-main)', fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={dispatchDeliverModal.useTargetTiba}
                onChange={(e) => setDispatchDeliverModal({ ...dispatchDeliverModal, useTargetTiba: e.target.checked })}
                style={{ marginTop: 2 }}
              />
              <span>
                Gunakan Target Tiba otomatis (default)
                <div style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 500, marginTop: 2 }}>
                  Target Tiba = Tanggal Order + Lead Time master outlet (per DO).
                </div>
              </span>
            </label>
            {!dispatchDeliverModal.useTargetTiba && (
              <label style={filterLabel}>
                Tanggal Aktual Tiba (manual)
                <input style={inputStyle} type="date" value={dispatchDeliverModal.tglAktualTiba} onChange={(e) => setDispatchDeliverModal({ ...dispatchDeliverModal, tglAktualTiba: e.target.value })} />
              </label>
            )}
            <label style={filterLabel}>
              Ekspedisi (opsional)
              <input style={inputStyle} value={dispatchDeliverModal.ekspedisi} onChange={(e) => setDispatchDeliverModal({ ...dispatchDeliverModal, ekspedisi: e.target.value })} placeholder="Contoh: JNE / J&T / Internal" />
            </label>
            <label style={filterLabel}>
              Catatan (opsional)
              <input style={inputStyle} value={dispatchDeliverModal.catatan} onChange={(e) => setDispatchDeliverModal({ ...dispatchDeliverModal, catatan: e.target.value })} placeholder="Catatan proses massal..." />
            </label>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={!!targetDispatchModal}
        title="Dispatch Semua (Sesuai Target Tiba)"
        description={targetDispatchModal ? `Proses semua baris PICKED/DISPATCHED sesuai filter aktif untuk ${entityLabel}.` : undefined}
        onClose={() => { if (!busy) setTargetDispatchModal(null); }}
        confirmLabel={busy ? 'Memproses...' : 'Dispatch Semua'}
        cancelLabel="Batal"
        onConfirm={() => void submitTargetDispatchAll()}
        busy={busy}
        maxWidth={580}
      >
        {targetDispatchModal && (
          <div style={{ display: 'grid', gap: 12, fontSize: 12 }}>
            <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', display: 'grid', gap: 4 }}>
              <div><b>Status:</b> {activeStatus || '-'} (hanya PICKED/DISPATCHED yang diproses; status lain di-skip)</div>
              <div><b>Entitas:</b> {entityLabel}</div>
              <div><b>Tanggal:</b> {fromDate || toDate ? `${fromDate || 'Awal'} s/d ${toDate || 'Akhir'}` : allDates ? 'Semua tanggal' : month ? `Bulan ${month}` : 'Semua tanggal'}</div>
              <div><b>Pencarian:</b> {query.trim() || '-'}</div>
              <div><b>OTD:</b> {otdFilter || 'ALL'}</div>
              <div><b>Jumlah pada filter aktif:</b> {fmtNum(outboundPaginationInfo.totalGroups)} No DO</div>
            </div>
            <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid #FDE68A', background: '#FFFBEB', color: '#92400E' }}>
              <div style={{ fontWeight: 800 }}>Target Tiba = Tanggal Order + Lead Time</div>
              <div style={{ marginTop: 3 }}>Lead time diambil dari Master Lead Time outlet. Baris tanpa lead time akan di-skip dengan alasan <b>LEAD_TIME_MISSING</b>.</div>
              <div style={{ marginTop: 3 }}>Batas aman maksimal <b>200 baris</b> per permintaan; jika melebihi batas, permintaan ditolak tanpa perubahan.</div>
            </div>
            <label className="wms-field-label">
              Ekspedisi (opsional)
              <input className="wms-input" value={targetDispatchModal.ekspedisi} onChange={(e) => setTargetDispatchModal({ ...targetDispatchModal, ekspedisi: e.target.value })} placeholder="Contoh: JNE / J&T / Internal" />
            </label>
            <label className="wms-field-label">
              Catatan (opsional)
              <input className="wms-input" value={targetDispatchModal.catatan} onChange={(e) => setTargetDispatchModal({ ...targetDispatchModal, catatan: e.target.value })} placeholder="Catatan proses massal..." />
            </label>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={!!batchModal}
        title="Batch Update Status DO"
        description={batchModal ? `Ubah status ${selectedCount} baris terpilih menjadi ${batchModal.status}.` : undefined}
        onClose={() => { if (!busy) setBatchModal(null); }}
        confirmLabel={busy ? 'Memproses...' : 'Terapkan Batch'}
        cancelLabel="Batal"
        onConfirm={() => void submitBatchStatus()}
        busy={busy}
      >
        {batchModal && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>Status tujuan: <b style={{ color: 'var(--text-main)' }}>{batchModal.status}</b> · {selectedCount} baris dipilih.</div>
            <label style={filterLabel}>
              Tanggal {batchModal.status === 'PICKED' ? 'Pick' : batchModal.status === 'DISPATCHED' ? 'Dispatch' : 'Aktual Tiba'}
              <input style={inputStyle} type="date" value={batchModal.tanggal} onChange={(e) => setBatchModal({ ...batchModal, tanggal: e.target.value })} />
            </label>
            <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>Hanya baris dengan transisi status yang valid yang akan diperbarui.</div>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={!!editDatesModal}
        title="Edit Tanggal DO"
        description={editDatesModal ? `${editDatesModal.row.noDo} — ${editDatesModal.row.kodeBarang}` : undefined}
        onClose={() => { if (!busy) setEditDatesModal(null); }}
        confirmLabel={busy ? 'Menyimpan...' : 'Simpan Tanggal'}
        cancelLabel="Batal"
        onConfirm={() => void submitEditDates()}
        busy={busy}
      >
        {editDatesModal && (
          <div style={{ display: 'grid', gap: 12 }}>
            <label style={filterLabel}>Tanggal Pick
              <input style={inputStyle} type="date" value={editDatesModal.tanggalPick} onChange={(e) => setEditDatesModal({ ...editDatesModal, tanggalPick: e.target.value })} />
            </label>
            <label style={filterLabel}>Tanggal Dispatch
              <input style={inputStyle} type="date" value={editDatesModal.tanggalDispatch} onChange={(e) => setEditDatesModal({ ...editDatesModal, tanggalDispatch: e.target.value })} />
            </label>
            <label style={filterLabel}>Tanggal Aktual Tiba
              <input style={inputStyle} type="date" value={editDatesModal.tglAktualTiba} onChange={(e) => setEditDatesModal({ ...editDatesModal, tglAktualTiba: e.target.value })} />
            </label>
            <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>Kosongkan tanggal untuk menghapus nilai. Selisih hari (OTD) dihitung ulang bila tanggal aktual tiba diisi.</div>
          </div>
        )}
      </DialogModal>

      <ImportModal
        open={leadImportOpen}
        title="Import Lead Time Outlet"
        description="Upsert lead time per kode outlet (master global)."
        templateName="template_import_lead_time"
        templateHeaders={['outlet', 'lead_time_hari']}
        templateRows={[['OUTLET-001', 3]]}
        onClose={() => setLeadImportOpen(false)}
        onImport={async (rows) => {
          const res = await fetch('/api/master-outlet/lead-time/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rows }),
          });
          const json = await res.json().catch(() => null);
          if (!res.ok || !json?.ok) throw new Error(json?.error || `Gagal import lead time (${res.status}).`);
          const s = json.summary ?? {};
          pushToast(s.failed > 0 ? 'warning' : 'success', `Import lead time: ${s.success || 0} berhasil, ${s.failed || 0} gagal.`);
          await onRefreshOutlets();
          await onReload();
          return {
            success: Number(s.success) || 0,
            failed: Number(s.failed) || 0,
            errors: Array.isArray(json.errors) ? json.errors.map((e: any) => `Baris ${e.row} (${e.outlet || '-'}): ${e.error}`) : [],
          };
        }}
      />
        </>
      )}

      <DialogModal
        open={!!syncOutletsResult}
        title="Hasil Sync Outlet ke Master"
        description={`Entitas ${entityLabel}: outlet/customer dari outbound_log telah dicocokkan ke master_outlet dan lead_time_outlet.`}
        onClose={() => setSyncOutletsResult(null)}
        cancelLabel="Tutup"
        maxWidth={860}
      >
        {syncOutletsResult && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(165px, 1fr))', gap: 10 }}>
              {[
                { label: 'Outlet Dipindai', value: fmtNum(syncOutletsResult.scannedOutlets), accent: color },
                { label: 'Baru Didaftarkan', value: fmtNum(syncOutletsResult.newlyRegistered), accent: 'var(--success)' },
                { label: 'Sudah di Master', value: fmtNum(syncOutletsResult.alreadyInMaster), accent: '#0B419C' },
                { label: 'Baris DO Diperbarui', value: fmtNum(syncOutletsResult.updatedOutboundRows), accent: '#D97706' },
              ].map((s) => (
                <div key={s.label} style={{ border: '1px solid var(--border-subtle)', borderRadius: 10, padding: '10px 12px', background: 'var(--surface-muted)' }}>
                  <div style={{ fontSize: 10, letterSpacing: '0.05em', textTransform: 'uppercase', color: 'var(--text-subtle)', fontWeight: 700 }}>{s.label}</div>
                  <div style={{ marginTop: 4, fontSize: 20, fontWeight: 800, color: s.accent, fontVariantNumeric: 'tabular-nums' }}>{s.value}</div>
                </div>
              ))}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-subtle)', lineHeight: 1.5 }}>
              Outlet baru otomatis mendapat kode kanonik (<b>ANM-</b> untuk ANEMONE, <b>CST-</b> untuk lainnya) lengkap dengan estimasi lead time J&amp;T sesuai entitas. Baris <b>outbound_log</b> yang kode/nama outlet-nya belum kanonik sudah diperbarui.
            </div>
            {syncOutletsResult.details.length > 0 && (
              <div style={{ overflowX: 'auto', overflowY: 'auto', maxHeight: 280, border: '1px solid var(--border-subtle)', borderRadius: 10 }}>
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={th}>Outlet Input</th>
                      <th style={th}>Kode Kanonik</th>
                      <th style={th}>Nama Kanonik</th>
                      <th style={th}>Kategori</th>
                      <th style={th}>Status</th>
                      <th style={{ ...th, textAlign: 'right' }}>Lead Time</th>
                      <th style={{ ...th, textAlign: 'right' }}>Baris DO</th>
                    </tr>
                  </thead>
                  <tbody>
                    {syncOutletsResult.details.map((d, idx) => (
                      <tr key={`${d.kodeOutlet}-${d.rawOutlet}-${idx}`}>
                        <td style={td}>{d.rawOutlet || '-'}</td>
                        <td style={{ ...td, fontWeight: 700 }}>{d.kodeOutlet}</td>
                        <td style={td}>{d.namaOutlet || '-'}</td>
                        <td style={td}>{d.kategori}</td>
                        <td style={td}>{d.isNewlyRegistered ? 'Baru' : 'Sudah ada'}</td>
                        <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>{d.leadTimeHari === null || d.leadTimeHari === undefined ? '-' : `${d.leadTimeHari} hari`}</td>
                        <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(d.updatedRows || 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </DialogModal>

      {showSyncWarnings && syncWarnings && (
        <DialogModal
          open={warningsModalOpen}
          title="Detail Peringatan Sinkronisasi Outbound"
          description={syncedAtLabel ? `Terakhir sync: ${syncedAtLabel}` : 'Perbandingan data GSheet dengan database.'}
          onClose={() => { if (!busy) setWarningsModalOpen(false); }}
          confirmLabel="Tandai Sudah Direview"
          cancelLabel="Tutup"
          onConfirm={() => void dismissSyncWarnings()}
          busy={busy}
          maxWidth={1100}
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
                  background: warningsTab === 'changed' ? '#FEF3C7' : 'var(--surface)',
                  borderColor: warningsTab === 'changed' ? '#D97706' : 'var(--border-subtle)',
                  color: warningsTab === 'changed' ? '#92400E' : 'var(--text-muted)',
                }}
                onClick={() => setWarningsTab('changed')}
              >
                Berubah di GSheet ({fmtNum(syncWarnings.changedCount ?? 0)})
              </button>
              <button
                type="button"
                className="wms-btn"
                style={{
                  minHeight: 32,
                  padding: '6px 12px',
                  fontWeight: 700,
                  background: warningsTab === 'missing' ? '#FEF3C7' : 'var(--surface)',
                  borderColor: warningsTab === 'missing' ? '#D97706' : 'var(--border-subtle)',
                  color: warningsTab === 'missing' ? '#92400E' : 'var(--text-muted)',
                }}
                onClick={() => setWarningsTab('missing')}
              >
                Hilang di GSheet ({fmtNum(syncWarnings.missingCount ?? 0)})
              </button>
            </div>

            {warningsTab === 'changed' ? (
              <div style={{ overflowX: 'auto' }}>
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={th}>No. DO</th>
                      <th style={th}>SKU</th>
                      <th style={th}>Tanggal</th>
                      <th style={th}>Status</th>
                      <th style={th}>Qty DB vs Sheet</th>
                      <th style={th}>Outlet DB vs Sheet</th>
                      <th style={th}>Pesan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changedWarnings.length === 0 ? (
                      <tr><td style={td} colSpan={7}><span style={{ color: 'var(--text-subtle)' }}>Tidak ada baris berubah.</span></td></tr>
                    ) : changedWarnings.map((w, idx) => (
                      <tr key={`${w.noDo}-${w.sku}-${w.tanggal}-${idx}`}>
                        <td style={td}>{w.noDo}</td>
                        <td style={td}>{w.sku}</td>
                        <td style={td}>{w.tanggal}</td>
                        <td style={td}><StatusPill status={w.status} /></td>
                        <td style={{ ...td, whiteSpace: 'nowrap' }}>{w.qtyDb === null ? '-' : fmtNum(w.qtyDb)} vs {fmtNum(w.qtySheet)}</td>
                        <td style={td}>{w.outletDb || '-'} vs {w.outletSheet || '-'}</td>
                        <td style={{ ...td, whiteSpace: 'normal', minWidth: 220 }}>{w.message}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={th}>No. DO</th>
                      <th style={th}>SKU</th>
                      <th style={th}>Tanggal</th>
                      <th style={{ ...th, textAlign: 'right' }}>Qty</th>
                      <th style={th}>Status</th>
                      <th style={th}>Outlet</th>
                    </tr>
                  </thead>
                  <tbody>
                    {missingWarnings.length === 0 ? (
                      <tr><td style={td} colSpan={6}><span style={{ color: 'var(--text-subtle)' }}>Tidak ada baris hilang.</span></td></tr>
                    ) : missingWarnings.map((w) => (
                      <tr key={w.id}>
                        <td style={td}>{w.noDo}</td>
                        <td style={td}>{w.sku}</td>
                        <td style={td}>{w.tanggal}</td>
                        <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{w.qty === null ? '-' : fmtNum(w.qty)}</td>
                        <td style={td}><StatusPill status={w.status} /></td>
                        <td style={td}>{w.outlet || '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
              Data yang hilang di GSheet tidak dihapus otomatis dari database. Hubungi SPV/HOD untuk review manual.
            </div>
          </div>
        </DialogModal>
      )}
    </section>
  );
}

function SmallKpiCard({ label, value, accent, sub }: { label: string; value: string; accent: string; sub?: string }) {
  return (
    <div style={{ border: '1px solid var(--border-subtle)', borderRadius: 10, padding: '10px 12px', background: 'var(--surface-muted)', minWidth: 0 }}>
      <div style={{ fontSize: 10, letterSpacing: '0.05em', color: 'var(--text-subtle)', fontWeight: 700 }}>{label}</div>
      <div style={{ marginTop: 4, fontSize: 19, fontWeight: 800, color: accent, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{value}</div>
      {sub ? <div style={{ marginTop: 3, fontSize: 10, color: 'var(--text-subtle)', fontWeight: 600 }}>{sub}</div> : null}
    </div>
  );
}

const filterLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 };
const schedulePill: React.CSSProperties = { display: 'inline-block', padding: '1px 7px', borderRadius: 999, fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)' };
const otdOnTime: React.CSSProperties = { display: 'inline-block', padding: '3px 8px', borderRadius: 999, fontSize: 10, fontWeight: 700, color: 'var(--success)', background: '#EDF7F1', border: '1px solid #C9E8D5' };
const otdDelay: React.CSSProperties = { display: 'inline-block', padding: '3px 8px', borderRadius: 999, fontSize: 10, fontWeight: 700, color: 'var(--danger)', background: '#FEF2F2', border: '1px solid #FECACA' };
