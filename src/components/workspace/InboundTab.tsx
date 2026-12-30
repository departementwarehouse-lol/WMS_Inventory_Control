'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import type { InboundCounts, InboundItem, InboundKpi, StockItem, WarehouseEntity, WorkspaceUser } from './types';
import type { TabularRow } from '@/lib/import-export';
import ImportModal from './ImportModal';
import { Field, StatusPill, buttonGhost, buttonPrimary, formGrid, inputStyle, kpiGrid, panel, todayWitaIso } from './shared';

type InboundForm = {
  noDokumen: string; tanggal: string; supplier: string; kodeBarang: string; namaBarang: string;
  qtyDiterima: string; qtyLolosQc: string; qtyReject: string; statusQc: string; catatan: string;
};

type QcForm = {
  id: number; tanggal: string; qtyDiterima: string; qtyLolosQc: string; qtyReject: string;
  pic: string; catatan: string; splitQc: boolean;
};

export type InboundQcPayload = {
  id: number;
  tanggal: string;
  qtyDiterima: number;
  qtyLolosQc: number;
  qtyReject: number;
  statusQc: string;
  pic: string;
  catatan: string;
  splitRemainder?: boolean;
  splitQcRemainder?: boolean;
  allowQtyAdjustment?: boolean;
};

function makeEmptyForm(): InboundForm {
  return { noDokumen: '', tanggal: todayWitaIso(), supplier: '', kodeBarang: '', namaBarang: '', qtyDiterima: '', qtyLolosQc: '', qtyReject: '0', statusQc: 'PASSED', catatan: '' };
}

function fmtNum(n: number) {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}
function fmtRupiah(n: number) {
  if (!Number.isFinite(n)) return 'Rp 0';
  return `Rp ${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
}

type HubView = 'menu' | 'rcv' | 'qc' | 'riwayat';
type HubIconName = 'rcv' | 'qc' | 'history';

function HubIcon({ name, size = 20 }: { name: HubIconName; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (name) {
    case 'rcv':
      return <svg {...common}><path d="M12 3v12" /><path d="m7 10 5 5 5-5" /><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></svg>;
    case 'qc':
      return <svg {...common}><path d="M9 11l3 3 8-8" /><path d="M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9" /></svg>;
    case 'history':
      return <svg {...common}><path d="M3 12a9 9 0 1 0 3-6.7" /><path d="M3 4v5h5" /><path d="M12 7v5l3 2" /></svg>;
  }
}

function iconBox(color: string): React.CSSProperties {
  return { width: 38, height: 38, borderRadius: 10, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: `color-mix(in srgb, ${color} 10%, transparent)`, color, border: `1px solid color-mix(in srgb, ${color} 22%, transparent)` };
}

function QcStatusPill({ status }: { status: string }) {
  const s = String(status || '').toUpperCase();
  if (s === 'PENDING_QC') {
    return (
      <span style={{ display: 'inline-block', padding: '5px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: '#D97706', background: '#FEF3C7', border: '1px solid #FDE68A' }}>
        PENDING_QC
      </span>
    );
  }
  if (s === 'RECEIVED' || s === 'PENDING_PUTAWAY') {
    return (
      <span style={{ display: 'inline-block', padding: '5px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: '#2563EB', background: '#EFF6FF', border: '1px solid #BFDBFE' }}>
        {s}
      </span>
    );
  }
  return <StatusPill status={status} />;
}

export default function InboundTab({
  entity, color, busy, rows, query, onQueryChange, onSearch, onSubmit, onQcSubmit, stockOptions, user,
  kpi, counts, statusFilter, onStatusChange, fromDate, toDate, onFromDateChange, onToDateChange, onResetDate, onImport,
  onReload,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  rows: InboundItem[];
  query: string;
  onQueryChange: (v: string) => void;
  onSearch: () => void;
  onSubmit: (form: InboundForm) => Promise<boolean>;
  onQcSubmit: (payload: InboundQcPayload) => Promise<boolean>;
  stockOptions: StockItem[];
  user: WorkspaceUser;
  kpi: InboundKpi;
  counts: InboundCounts;
  statusFilter: string;
  onStatusChange: (v: string) => void;
  fromDate: string;
  toDate: string;
  onFromDateChange: (v: string) => void;
  onToDateChange: (v: string) => void;
  onResetDate: () => void;
  onImport: (rows: TabularRow[]) => Promise<{ success: number; failed: number; errors?: string[] }>;
  onReload?: () => void;
}) {
  const viewer = String(user?.role || '').toUpperCase() === 'VIEWER';
  const manager = ['SPV', 'SUPERVISOR', 'HOD'].includes(String(user?.role || '').trim().toUpperCase());
  const entityLabel = entity === 'EPIC' ? 'CV. EPIC' : 'PT. GEA';
  const [hubView, setHubView] = useState<HubView>('menu');
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [form, setForm] = useState<InboundForm>(makeEmptyForm);
  const [page, setPage] = useState(1);
  const [qcRow, setQcRow] = useState<InboundItem | null>(null);
  const [qcForm, setQcForm] = useState<QcForm | null>(null);
  const [quick, setQuick] = useState<{ mode: 'putaway' | 'karantina'; row: InboundItem } | null>(null);
  const [rcvQuery, setRcvQuery] = useState('');
  const [rcvRow, setRcvRow] = useState<InboundItem | null>(null);
  const [rcvForm, setRcvForm] = useState<{ qtyDiterima: string; tanggal: string; statusQc: string; catatan: string } | null>(null);
  const [rcvNotice, setRcvNotice] = useState<{ qty: number; sisa: number } | null>(null);
  const [qcQueue, setQcQueue] = useState<InboundItem[]>([]);
  const [qcLoading, setQcLoading] = useState(false);
  const [qcQuery, setQcQuery] = useState('');
  const [qcNotice, setQcNotice] = useState<string | null>(null);
  const [qcNoticeTone, setQcNoticeTone] = useState<'success' | 'error'>('success');
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchTanggal, setBatchTanggal] = useState(todayWitaIso());
  const [batchNomorPo, setBatchNomorPo] = useState('');
  const [rcvBatchOpen, setRcvBatchOpen] = useState(false);
  const [rcvBatchBusy, setRcvBatchBusy] = useState(false);
  const [rcvBatchTanggal, setRcvBatchTanggal] = useState(todayWitaIso());
  const [rcvBatchNomorPo, setRcvBatchNomorPo] = useState('');
  const [rcvBatchNotice, setRcvBatchNotice] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [bulkMenuOpen, setBulkMenuOpen] = useState(false);
  const bulkMenuRef = useRef<HTMLDivElement | null>(null);
  const [receivedOpen, setReceivedOpen] = useState(false);
  const [receivedBusy, setReceivedBusy] = useState(false);
  const [receivedNomorPo, setReceivedNomorPo] = useState('');
  const [receivedNotice, setReceivedNotice] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  useEffect(() => { setPage(1); }, [query, rows, hubView]);

  useEffect(() => {
    if (!bulkMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (target && bulkMenuRef.current && !bulkMenuRef.current.contains(target)) {
        setBulkMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBulkMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [bulkMenuOpen]);

  const skuOptions = useMemo<SearchableOption[]>(() => {
    return stockOptions.map((s) => ({
      value: s.kodeBarang,
      label: `${s.kodeBarang} — ${s.namaBarang}`,
      subLabel: `Stok Aktif: ${s.saldo} ${s.satuan || 'Pcs'}`,
      keywords: `${s.namaBarang} ${s.kodeBarang}`,
    }));
  }, [stockOptions]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await onSubmit(form);
    if (ok) {
      setForm(makeEmptyForm());
      setOpen(false);
    }
  }

  function openQc(r: InboundItem) {
    setQcRow(r);
    setQcForm({
      id: r.id,
      tanggal: r.tanggal || todayWitaIso(),
      qtyDiterima: String(Number(r.qtyDiterima) > 0 ? r.qtyDiterima : (r.qtyTarget ?? 0)),
      qtyLolosQc: String(String(r.statusQc || '').toUpperCase() === 'RECEIVED' ? Number(r.qtyDiterima || 0) : Number(r.qtyLolosQc || 0)),
      qtyReject: String(r.qtyReject ?? 0),
      pic: r.pic || user?.namaLengkap || '',
      catatan: r.catatan || '',
      splitQc: true,
    });
  }

  async function handleQcSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!qcForm) return;
    if (!qcAutoStatus) return;
    if (qcAdjusted && !qcForm.catatan.trim()) return;
    const payload: InboundQcPayload = {
      id: qcForm.id,
      tanggal: qcForm.tanggal,
      qtyDiterima: Number(qcForm.qtyDiterima),
      qtyLolosQc: Number(qcForm.qtyLolosQc),
      qtyReject: qcForm.qtyReject === '' ? 0 : Number(qcForm.qtyReject),
      statusQc: qcAutoStatus,
      pic: qcForm.pic,
      catatan: qcForm.catatan,
      splitQcRemainder: qcWillSplit,
      allowQtyAdjustment: qcAdjusted,
    };
    const ok = await onQcSubmit(payload);
    if (ok) {
      setQcNoticeTone('success');
      setQcNotice(qcWillSplit
        ? `QC bertahap: ${fmtNum(qcProcessed)} unit diproses, sisa ${fmtNum(qcQtyDiterima - qcProcessed)} unit tetap di antrean QC & Putaway.`
        : `QC disimpan: ${fmtNum(qcProcessed)} unit (${qcAutoStatus}).`);
      setQcRow(null);
      setQcForm(null);
      await loadQcQueue();
    }
  }

  async function submitQuickAction() {
    if (!quick) return;
    const r = quick.row;
    const qtyDiterima = Number(r.qtyDiterima) > 0 ? Number(r.qtyDiterima) : Number(r.qtyTarget ?? 0);
    const qtyReject = quick.mode === 'karantina' ? Math.max(0, Number(r.qtyReject || 0) || qtyDiterima) : 0;
    const qtyLolosQc = quick.mode === 'putaway' ? Math.max(0, qtyDiterima - qtyReject) : Math.max(0, qtyDiterima - qtyReject);
    const payload: InboundQcPayload = {
      id: r.id,
      tanggal: r.tanggal || todayWitaIso(),
      qtyDiterima,
      qtyLolosQc: quick.mode === 'putaway' ? (Number(r.qtyLolosQc) > 0 ? Number(r.qtyLolosQc) : qtyDiterima) : 0,
      qtyReject: quick.mode === 'putaway' ? Number(r.qtyReject || 0) : (qtyDiterima > 0 ? qtyDiterima : Number(r.qtyReject || 0)),
      statusQc: quick.mode === 'putaway' ? 'PASSED' : 'REJECTED',
      pic: r.pic || user?.namaLengkap || '',
      catatan: quick.mode === 'putaway'
        ? [r.catatan || '', '[Putaway selesai via web]'].filter(Boolean).join(' ').trim()
        : [r.catatan || '', '[Dipindahkan ke karantina via web]'].filter(Boolean).join(' ').trim(),
    };
    const ok = await onQcSubmit(payload);
    if (ok) { setQuick(null); void loadQcQueue(); }
  }

  const rcvRows = useMemo(() => rows.filter((r) => {
    const s = String(r.statusQc || '').toUpperCase();
    return s === 'PENDING_QC' && (!!r.pengajuanId || !!r.noDokumen);
  }), [rows]);

  const loadQcQueue = useCallback(async () => {
    setQcLoading(true);
    try {
      const fetchQueue = async (status: string) => {
        const res = await fetch(`/api/warehouse/${entity.toLowerCase()}/inbound?status=${status}&limit=200`, { cache: 'no-store' });
        const json = await res.json().catch(() => ({}));
        return res.ok && json?.ok && Array.isArray(json.rows) ? (json.rows as InboundItem[]) : [];
      };
      const [received, putaway] = await Promise.all([fetchQueue('RECEIVED'), fetchQueue('PENDING_PUTAWAY')]);
      const byId = new Map<number, InboundItem>();
      for (const r of [...received, ...putaway]) byId.set(r.id, r);
      setQcQueue(Array.from(byId.values()));
    } catch {
      /* diam */
    } finally {
      setQcLoading(false);
    }
  }, [entity]);

  useEffect(() => { if (hubView === 'qc') void loadQcQueue(); }, [hubView, loadQcQueue]);

  const filteredQcQueue = useMemo(() => {
    const q = qcQuery.trim().toLowerCase();
    if (!q) return qcQueue;
    return qcQueue.filter((r) => `${r.kodeBarang} ${r.namaBarang || ''} ${r.noDokumen} ${r.supplier || ''}`.toLowerCase().includes(q));
  }, [qcQueue, qcQuery]);

  const batchPoOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of filteredQcQueue) {
      const po = String(r.noDokumen || '').trim();
      if (po) set.add(po);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [filteredQcQueue]);

  const batchScopedQueue = useMemo(() => {
    const po = batchNomorPo.trim().toUpperCase();
    if (!po) return filteredQcQueue;
    return filteredQcQueue.filter((r) => String(r.noDokumen || '').trim().toUpperCase() === po);
  }, [filteredQcQueue, batchNomorPo]);

  const batchCandidates = useMemo(() => batchScopedQueue.slice(0, 200), [batchScopedQueue]);

  async function submitBatchPutawayComplete() {
    if (batchCandidates.length === 0) { setBatchOpen(false); return; }
    setBatchBusy(true);
    try {
      const res = await fetch(`/api/warehouse/${entity.toLowerCase()}/inbound`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'batch_putaway_complete',
          ids: batchCandidates.map((r) => r.id),
          tanggalPutaway: batchTanggal,
          ...(batchNomorPo.trim() ? { nomorPo: batchNomorPo.trim() } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || 'Gagal memproses Putaway Complete Semua.');
      const updated = Number(json.updatedCount ?? json.updated ?? 0);
      const skipped = Number(json.skipped ?? 0);
      const failed = Number(json.failed ?? 0);
      const total = Number(json.total ?? (updated + skipped + failed));
      setQcNoticeTone(failed > 0 ? 'error' : 'success');
      setQcNotice(`Putaway Complete Semua selesai: ${updated} berhasil, ${skipped} dilewati, ${failed} gagal, total ${total}.`);
      setBatchOpen(false);
      await loadQcQueue();
      onReload?.();
    } catch (e: any) {
      setQcNoticeTone('error');
      setQcNotice(e?.message || 'Gagal memproses Putaway Complete Semua.');
      setBatchOpen(false);
    } finally {
      setBatchBusy(false);
    }
  }

  const filteredRcv = useMemo(() => {
    const q = rcvQuery.trim().toLowerCase();
    if (!q) return rcvRows;
    return rcvRows.filter((r) => `${r.kodeBarang} ${r.namaBarang || ''} ${r.noDokumen} ${r.supplier || ''}`.toLowerCase().includes(q));
  }, [rcvRows, rcvQuery]);

  const rcvPoOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of filteredRcv) {
      const po = String(r.noDokumen || '').trim();
      if (po) set.add(po);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [filteredRcv]);

  const rcvScopedQueue = useMemo(() => {
    const po = rcvBatchNomorPo.trim().toUpperCase();
    if (!po) return filteredRcv;
    return filteredRcv.filter((r) => String(r.noDokumen || '').trim().toUpperCase() === po);
  }, [filteredRcv, rcvBatchNomorPo]);

  async function submitRcvBatchPutawayComplete() {
    if (rcvScopedQueue.length === 0) { setRcvBatchOpen(false); return; }
    setRcvBatchBusy(true);
    try {
      const res = await fetch(`/api/warehouse/${entity.toLowerCase()}/inbound`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'batch_putaway_complete',
          allMatching: true,
          includePendingQc: true,
          q: rcvQuery.trim(),
          tanggalPutaway: rcvBatchTanggal,
          ...(rcvBatchNomorPo.trim() ? { nomorPo: rcvBatchNomorPo.trim() } : {}),
          ...(fromDate ? { from: fromDate } : {}),
          ...(toDate ? { to: toDate } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || 'Gagal memproses Putaway Complete Semua (RCV).');
      const updated = Number(json.updatedCount ?? json.updated ?? 0);
      const skipped = Number(json.skipped ?? 0);
      const failed = Number(json.failed ?? 0);
      const total = Number(json.total ?? (updated + skipped + failed));
      setRcvBatchNotice({
        tone: failed > 0 ? 'error' : 'success',
        message: `Putaway Complete Semua (RCV) selesai: ${updated} berhasil, ${skipped} dilewati, ${failed} gagal, total ${total}.`,
      });
      setRcvBatchOpen(false);
      onReload?.();
    } catch (e: any) {
      setRcvBatchNotice({
        tone: 'error',
        message: e?.message || 'Gagal memproses Putaway Complete Semua (RCV).',
      });
      setRcvBatchOpen(false);
    } finally {
      setRcvBatchBusy(false);
    }
  }

  const bulkPoOptions = hubView === 'rcv' ? rcvPoOptions : batchPoOptions;
  const bulkActiveQuery = hubView === 'rcv' ? rcvQuery : qcQuery;
  const receivedScopedEstimate = useMemo(() => {
    if (hubView !== 'rcv') return null;
    const po = receivedNomorPo.trim().toUpperCase();
    if (!po) return filteredRcv.length;
    return filteredRcv.filter((r) => String(r.noDokumen || '').trim().toUpperCase() === po).length;
  }, [hubView, receivedNomorPo, filteredRcv]);

  async function submitBulkReceived() {
    if (receivedBusy) return;
    setReceivedBusy(true);
    try {
      const res = await fetch(`/api/warehouse/${entity.toLowerCase()}/inbound`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'BULK_RECEIVED',
          allMatching: true,
          q: bulkActiveQuery.trim(),
          ...(receivedNomorPo.trim() ? { nomorPo: receivedNomorPo.trim() } : {}),
          ...(fromDate ? { from: fromDate } : {}),
          ...(toDate ? { to: toDate } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || 'Gagal memproses Received Semua.');
      const updated = Number(json.updatedCount ?? json.updated ?? 0);
      const skipped = Number(json.skipped ?? 0);
      const failed = Number(json.failed ?? 0);
      setReceivedNotice({
        tone: failed > 0 ? 'error' : 'success',
        message: `Received Semua selesai: ${updated} baris diperbarui, ${skipped} dilewati, ${failed} gagal.`,
      });
      setReceivedOpen(false);
      await loadQcQueue();
      onReload?.();
    } catch (e: any) {
      setReceivedNotice({
        tone: 'error',
        message: e?.message || 'Gagal memproses Received Semua.',
      });
      setReceivedOpen(false);
    } finally {
      setReceivedBusy(false);
    }
  }

  function openReceivedDialog() {
    setBulkMenuOpen(false);
    setReceivedNomorPo('');
    setReceivedOpen(true);
  }

  function openPutawayDialog() {
    setBulkMenuOpen(false);
    if (hubView === 'rcv') {
      setRcvBatchTanggal(todayWitaIso());
      setRcvBatchNomorPo('');
      setRcvBatchOpen(true);
    } else {
      setBatchTanggal(todayWitaIso());
      setBatchNomorPo('');
      setBatchOpen(true);
    }
  }

  const receivedCount = Number((counts as any)?.RECEIVED ?? 0);

  const rcvQtyNum = Number(rcvForm?.qtyDiterima ?? 0);
  const rcvTargetNum = Number(rcvRow?.qtyTarget ?? 0);
  const rcvWillSplit = !!rcvForm && rcvForm.statusQc === 'RECEIVED' && rcvQtyNum > 0 && rcvTargetNum > 0 && rcvQtyNum < rcvTargetNum;

  const qcRowStatus = String(qcRow?.statusQc || '').toUpperCase();
  const qcProcessed = Number(qcForm?.qtyLolosQc || 0) + Number(qcForm?.qtyReject || 0);
  const qcQtyDiterima = Number(qcForm?.qtyDiterima || 0);
  const qcCanSplit = qcRowStatus === 'RECEIVED' && qcProcessed > 0 && qcProcessed < qcQtyDiterima;
  const qcWillSplit = qcCanSplit && !!qcForm?.splitQc;
  const qcDiff = qcProcessed - qcQtyDiterima;
  const qcAdjusted = !!qcForm && !qcWillSplit && Math.abs(qcDiff) > 0.0001;
  const qcNeedsNote = qcAdjusted && !String(qcForm?.catatan || '').trim();
  const qcLolosNum = Number(qcForm?.qtyLolosQc || 0);
  const qcRejectNum = Number(qcForm?.qtyReject || 0);
  const qcAutoStatus = qcLolosNum > 0 && qcRejectNum === 0
    ? 'PUTAWAY_COMPLETED'
    : qcLolosNum > 0 && qcRejectNum > 0
      ? 'PARTIAL'
      : qcLolosNum === 0 && qcRejectNum > 0
        ? 'REJECTED'
        : '';
  const qcAutoStatusLabel = qcAutoStatus === 'PUTAWAY_COMPLETED'
    ? 'Selesai QC & Putaway Rak'
    : qcAutoStatus === 'PARTIAL'
      ? 'Sebagian Putaway, Sebagian Reject'
      : qcAutoStatus === 'REJECTED'
        ? 'Reject / Karantina'
        : 'Isi Qty Lolos QC / Qty Reject';

  function openRcv(r: InboundItem) {
    setRcvNotice(null);
    setRcvRow(r);
    setRcvForm({
      qtyDiterima: String(r.qtyTarget ?? r.qtyDiterima ?? 0),
      tanggal: todayWitaIso(),
      statusQc: 'RECEIVED',
      catatan: '',
    });
  }

  async function handleRcvSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!rcvRow || !rcvForm) return;
    const qty = Number(rcvForm.qtyDiterima);
    if (!Number.isFinite(qty) || qty < 0) return;
    const target = Number(rcvRow.qtyTarget ?? 0);
    const isSplit = rcvForm.statusQc === 'RECEIVED' && qty > 0 && target > 0 && qty < target;
    const ok = await onQcSubmit({
      id: rcvRow.id,
      tanggal: rcvForm.tanggal,
      qtyDiterima: qty,
      qtyLolosQc: 0,
      qtyReject: 0,
      statusQc: rcvForm.statusQc,
      pic: rcvRow.pic || user?.namaLengkap || '',
      catatan: rcvForm.catatan,
      splitRemainder: isSplit,
    });
    if (ok) {
      if (isSplit) setRcvNotice({ qty, sisa: target - qty });
      void loadQcQueue();
      setRcvRow(null);
      setRcvForm(null);
    }
  }

  const paged = paginate(rows, page, 10);

  const statusTabs = [
    { value: '', label: 'Semua', count: counts?.ALL ?? 0 },
    { value: 'PUTAWAY_QUEUE', label: 'Antrean Putaway', count: counts?.PUTAWAY_QUEUE ?? ((counts?.PENDING_QC ?? 0) + (counts?.PENDING_PUTAWAY ?? 0)) },
    { value: 'KARANTINA', label: 'Karantina', count: counts?.KARANTINA ?? ((counts?.PARTIAL ?? 0) + (counts?.REJECTED ?? 0)) },
    { value: 'PASSED', label: 'Lolos QC', count: counts?.PASSED ?? 0 },
  ];

  const MENU: Array<{ key: Exclude<HubView, 'menu'>; label: string; desc: string; icon: HubIconName; meta: string }> = [
    { key: 'rcv', label: 'RCV (Penerimaan Barang)', desc: 'Antrean SKU dari pengajuan approved. Klik produk untuk mencatat qty diterima lalu pindah ke QC.', icon: 'rcv', meta: `${rcvRows.length} SKU antrean` },
    { key: 'qc', label: 'QC & Putaway', desc: 'Barang sudah diterima: isi hasil QC, selesaikan putaway, atau pindahkan ke karantina.', icon: 'qc', meta: `${receivedCount} RECEIVED · ${counts?.PENDING_PUTAWAY ?? 0} putaway` },
    { key: 'riwayat', label: 'Riwayat Inbound', desc: 'Seluruh data inbound: KPI, filter status & tanggal, input manual, import, dan aksi QC lama.', icon: 'history', meta: `${counts?.ALL ?? rows.length} baris` },
  ];
  const VIEW_TITLE: Record<Exclude<HubView, 'menu'>, string> = {
    rcv: 'RCV (Penerimaan Barang)',
    qc: 'QC & Putaway',
    riwayat: 'Riwayat Inbound',
  };

  return (
    <section style={{ marginTop: 14 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        {hubView !== 'menu' && (
          <button type="button" style={buttonGhost} onClick={() => setHubView('menu')}>← Kembali</button>
        )}
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)' }}>
          Inbound &amp; QC{hubView !== 'menu' ? ` / ${VIEW_TITLE[hubView]}` : ''}
        </div>
        <span style={{ fontSize: 10, fontWeight: 800, color, background: 'var(--surface-muted)', border: '1px solid var(--brand-border)', borderRadius: 999, padding: '2px 8px' }}>{entityLabel}</span>
        {busy ? <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>Memuat…</span> : null}
      </div>

      {hubView === 'menu' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
          {MENU.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setHubView(m.key)}
              style={{ ...panel, textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 8 }}
            >
              <span style={iconBox(color)}><HubIcon name={m.icon} size={20} /></span>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{m.label}</div>
              <div style={{ fontSize: 11, color: 'var(--text-subtle)', lineHeight: 1.5 }}>{m.desc}</div>
              <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-subtle)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{m.meta}</div>
            </button>
          ))}
        </div>
      )}

      {hubView === 'rcv' && (
        <div style={panel}>
          {rcvNotice && (
            <NoticeBanner onClose={() => setRcvNotice(null)}>
              {fmtNum(rcvNotice.qty)} unit pindah ke antrean QC. Sisa {fmtNum(rcvNotice.sisa)} unit tetap di antrean RCV.
            </NoticeBanner>
          )}
          {rcvBatchNotice && (
            <NoticeBanner tone={rcvBatchNotice.tone} onClose={() => setRcvBatchNotice(null)}>
              {rcvBatchNotice.message}
            </NoticeBanner>
          )}
          {receivedNotice && (
            <NoticeBanner tone={receivedNotice.tone} onClose={() => setReceivedNotice(null)}>
              {receivedNotice.message}
            </NoticeBanner>
          )}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 12 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, flex: 1, minWidth: 220, maxWidth: 380 }}>
              Cari SKU / Nama / No PO
              <input style={inputStyle} placeholder="Cari SKU, nama produk, No PO, supplier..." value={rcvQuery} onChange={(e) => setRcvQuery(e.target.value)} />
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>{filteredRcv.length} SKU menunggu penerimaan</div>
              {manager && (
                <BulkActionDropdown
                  color={color}
                  open={bulkMenuOpen}
                  containerRef={bulkMenuRef}
                  disabled={busy || rcvBatchBusy || receivedBusy}
                  putawayDisabled={busy || rcvBatchBusy || receivedBusy || filteredRcv.length === 0}
                  onToggle={() => setBulkMenuOpen((v) => !v)}
                  onReceivedSemua={openReceivedDialog}
                  onPutawaySemua={openPutawayDialog}
                />
              )}
            </div>
          </div>
          <div style={{ display: 'grid', gap: 8 }}>
            {filteredRcv.length === 0 ? (
              <EmptyState>Tidak ada antrean RCV. Antrean muncul dari pengajuan yang sudah di-approve.</EmptyState>
            ) : filteredRcv.map((r) => (
              <QueueCard
                key={r.id}
                onOpen={() => openRcv(r)}
                disabled={busy}
                left={
                  <>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{r.kodeBarang} — {r.namaBarang || '-'}</div>
                    <div style={{ marginTop: 4, fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600 }}>PO {r.noDokumen} · {r.supplier || '-'}</div>
                  </>
                }
                stats={<QueueStat label="TARGET QTY PO" value={fmtNum(r.qtyTarget ?? 0)} color={color} />}
              />
            ))}
          </div>
        </div>
      )}

      {hubView === 'qc' && (
        <div style={panel}>
          {qcNotice && (
            <NoticeBanner tone={qcNoticeTone} onClose={() => setQcNotice(null)}>{qcNotice}</NoticeBanner>
          )}
          {receivedNotice && (
            <NoticeBanner tone={receivedNotice.tone} onClose={() => setReceivedNotice(null)}>
              {receivedNotice.message}
            </NoticeBanner>
          )}
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 12 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, flex: 1, minWidth: 220, maxWidth: 380 }}>
              Cari SKU / Nama / No PO / Supplier
              <input style={inputStyle} placeholder="Cari SKU, nama produk, No PO, supplier..." value={qcQuery} onChange={(e) => setQcQuery(e.target.value)} />
            </label>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <div style={{ fontSize: 12, color: 'var(--text-subtle)' }}>{filteredQcQueue.length} baris antrean{qcLoading ? ' · Memuat…' : ''}</div>
              {manager && (
                <BulkActionDropdown
                  color={color}
                  open={bulkMenuOpen}
                  containerRef={bulkMenuRef}
                  disabled={busy || batchBusy || receivedBusy}
                  putawayDisabled={busy || batchBusy || receivedBusy || qcLoading || batchCandidates.length === 0}
                  onToggle={() => setBulkMenuOpen((v) => !v)}
                  onReceivedSemua={openReceivedDialog}
                  onPutawaySemua={openPutawayDialog}
                />
              )}
            </div>
          </div>
          <div style={{ display: 'grid', gap: 8 }}>
            {filteredQcQueue.length === 0 ? (
              <EmptyState>Tidak ada barang di antrean QC &amp; Putaway.</EmptyState>
            ) : filteredQcQueue.map((r) => (
              <QueueCard
                key={r.id}
                onOpen={() => openQc(r)}
                disabled={busy}
                left={
                  <>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{r.kodeBarang} — {r.namaBarang || '-'}</div>
                    <div style={{ marginTop: 4, fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600 }}>PO {r.noDokumen} · {r.supplier || '-'}</div>
                  </>
                }
                stats={<QueueStat label="QTY DITERIMA" value={fmtNum(r.qtyDiterima)} color={color} />}
                statusPill={<QcStatusPill status={r.statusQc} />}
              />
            ))}
          </div>
        </div>
      )}

      {hubView === 'riwayat' && (
        <div style={{ ...kpiGrid, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 12 }}>
          {[
            { label: 'ANTREAN PUTAWAY', value: fmtNum(kpi?.pendingQc ?? 0), accent: '#D97706' },
            { label: 'TOTAL QC PASS', value: fmtNum(kpi?.totalLolosQc ?? 0), accent: 'var(--success)' },
            { label: 'TOTAL KARANTINA', value: fmtNum(kpi?.totalReject ?? 0), accent: 'var(--danger)' },
            { label: 'SUPPLIER', value: fmtNum(kpi?.totalSupplier ?? 0), accent: '#0B419C' },
          ].map((k) => (
            <div key={k.label} style={{ ...panel, padding: '14px 16px', minWidth: 0 }}>
              <div style={{ fontSize: 11, letterSpacing: '0.05em', color: 'var(--text-subtle)', fontWeight: 700 }}>{k.label}</div>
              <div style={{ marginTop: 6, fontSize: 24, fontWeight: 800, color: k.accent, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{k.value}</div>
            </div>
          ))}
        </div>
      )}

      {hubView === 'riwayat' && (
      <div style={panel}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', flex: 1 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, flex: 1, minWidth: 220, maxWidth: 360 }}>
              Pencarian
              <input style={inputStyle} placeholder="Cari No PO, supplier, SKU..." value={query} onChange={(e) => onQueryChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSearch(); } }} />
            </label>
            <label style={filterLabel}>
              Dari
              <input style={{ ...inputStyle, width: 150 }} type="date" value={fromDate} onChange={(e) => onFromDateChange(e.target.value)} />
            </label>
            <label style={filterLabel}>
              Sampai
              <input style={{ ...inputStyle, width: 150 }} type="date" value={toDate} onChange={(e) => onToDateChange(e.target.value)} />
            </label>
            <button style={buttonGhost} onClick={onSearch} disabled={busy} type="button">Cari</button>
            <button style={buttonGhost} onClick={onResetDate} disabled={busy} type="button">Semua</button>
          </div>
          {!viewer && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button style={buttonGhost} onClick={() => setImportOpen(true)} disabled={busy} type="button">Import Data</button>
              <button style={buttonPrimary(color)} onClick={() => setOpen(true)} disabled={busy} type="button">+ Input Inbound</button>
            </div>
          )}
        </div>

        {hubView === 'riwayat' && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          {statusTabs.map((t) => {
            const active = (statusFilter || '') === t.value;
            return (
              <button
                key={t.value || 'ALL'}
                type="button"
                onClick={() => onStatusChange(t.value)}
                disabled={busy}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '7px 11px', borderRadius: 999, border: `1px solid ${active ? color : 'var(--border-strong)'}`, background: active ? 'var(--brand-soft)' : 'var(--surface)', color: active ? color : 'var(--text-muted)', fontSize: 12, fontWeight: 700, cursor: 'pointer', minHeight: 34 }}
              >
                {t.label}
                <span style={{ minWidth: 20, textAlign: 'center', padding: '1px 7px', borderRadius: 999, fontSize: 10, fontWeight: 800, background: active ? color : 'var(--border-subtle)', color: active ? 'var(--surface)' : 'var(--text-muted)' }}>{fmtNum(t.count ?? 0)}</span>
              </button>
            );
          })}
        </div>
        )}

        <div style={{ display: 'grid', gap: 8 }}>
          {paged.length === 0 ? (
            <EmptyState>Belum ada data inbound.</EmptyState>
          ) : paged.map((r) => {
            const statusUpper = String(r.statusQc || '').toUpperCase();
            const pendingQc = statusUpper === 'PENDING_QC' || statusUpper === 'PENDING_PUTAWAY' || statusUpper === 'RECEIVED';
            return (
              <QueueCard
                key={r.id}
                left={
                  <>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{r.kodeBarang} — {r.namaBarang || '-'}</span>
                      <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', background: 'var(--surface)', border: '1px solid var(--border-subtle)', borderRadius: 999, padding: '1px 7px' }}>{r.noDokumen}</span>
                      {r.pengajuanId ? (
                        <span style={{ fontSize: 10, fontWeight: 700, color: '#0B419C', background: 'var(--brand-soft)', border: '1px solid var(--brand-border)', borderRadius: 999, padding: '1px 7px' }}>Dari PO</span>
                      ) : null}
                    </div>
                    <div style={{ marginTop: 4, display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600 }}>
                      <span>Supplier: {r.supplier || '-'}</span>
                      <span>Tanggal: {r.tanggal || '-'}</span>
                      <span>PIC: {r.pic || '-'}</span>
                    </div>
                  </>
                }
                stats={
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <QueueStat label="TARGET" value={pendingQc && r.qtyTarget !== null ? fmtNum(r.qtyTarget) : '-'} />
                    <QueueStat label="LOLOS" value={fmtNum(r.qtyLolosQc)} color="var(--success)" />
                    <QueueStat label="REJECT" value={fmtNum(r.qtyReject)} color="var(--danger)" />
                  </div>
                }
                statusPill={<QcStatusPill status={r.statusQc} />}
                actions={!viewer ? (
                  <>
                    <button type="button" className="wms-btn" style={{ minHeight: 30, padding: '5px 8px', fontSize: 11 }} onClick={() => openQc(r)} disabled={busy}>Terima &amp; QC</button>
                    {pendingQc && (
                      <button type="button" className="wms-btn" style={{ minHeight: 30, padding: '5px 8px', fontSize: 11, borderColor: '#86EFAC', color: 'var(--success)', background: '#F0FDF4' }} onClick={() => setQuick({ mode: 'putaway', row: r })} disabled={busy}>Selesai Putaway</button>
                    )}
                    {statusUpper !== 'REJECTED' && (
                      <button type="button" className="wms-btn" style={{ minHeight: 30, padding: '5px 8px', fontSize: 11, borderColor: '#FECACA', color: 'var(--danger)', background: '#FEF2F2' }} onClick={() => setQuick({ mode: 'karantina', row: r })} disabled={busy}>Karantina</button>
                    )}
                  </>
                ) : undefined}
              />
            );
          })}
        </div>
        <TablePagination total={rows.length} page={page} pageSize={10} onPageChange={setPage} />
      </div>
      )}

      <DialogModal
        open={open}
        title="Input Inbound & QC"
        description="Catat penerimaan barang masuk dan hasil QC ke gudang."
        onClose={() => { if (!busy) setOpen(false); }}
        confirmLabel="Simpan Inbound"
        cancelLabel="Batal"
        onConfirm={() => { const formEl = document.getElementById('inbound-form') as HTMLFormElement | null; formEl?.requestSubmit(); }}
        busy={busy}
      >
        <form id="inbound-form" onSubmit={handleSubmit} style={formGrid}>
          <Field label="No Dokumen"><input style={inputStyle} value={form.noDokumen} onChange={(e) => setForm({ ...form, noDokumen: e.target.value })} required /></Field>
          <Field label="Tanggal"><input style={inputStyle} type="date" value={form.tanggal} onChange={(e) => setForm({ ...form, tanggal: e.target.value })} /></Field>
          <Field label="Supplier"><input style={inputStyle} value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} /></Field>
          <Field label="Kode Barang">
            <SearchableSelect
              value={form.kodeBarang}
              onChange={(v) => setForm((prev) => ({ ...prev, kodeBarang: v }))}
              onSelectOption={(opt) => {
                const found = stockOptions.find((s) => s.kodeBarang === opt?.value);
                setForm((prev) => ({ ...prev, kodeBarang: opt?.value ?? prev.kodeBarang, namaBarang: found?.namaBarang ?? prev.namaBarang }));
              }}
              options={skuOptions}
              placeholder="Cari kode / nama barang..."
              required
            />
          </Field>
          <Field label="Qty Diterima"><input style={inputStyle} type="number" step="any" value={form.qtyDiterima} onChange={(e) => setForm({ ...form, qtyDiterima: e.target.value })} required /></Field>
          <Field label="Qty Lolos QC"><input style={inputStyle} type="number" step="any" value={form.qtyLolosQc} onChange={(e) => setForm({ ...form, qtyLolosQc: e.target.value })} required /></Field>
          <Field label="Qty Reject"><input style={inputStyle} type="number" step="any" value={form.qtyReject} onChange={(e) => setForm({ ...form, qtyReject: e.target.value })} /></Field>
          <Field label="Status QC">
            <select style={inputStyle} value={form.statusQc} onChange={(e) => setForm({ ...form, statusQc: e.target.value })}>
              <option value="PASSED">PASSED</option><option value="PARTIAL">PARTIAL</option><option value="REJECTED">REJECTED</option>
            </select>
          </Field>
        </form>
      </DialogModal>

      <DialogModal
        open={!!qcRow}
        title="QC & Putaway Inbound"
        description={qcRow ? `${qcRow.noDokumen} — ${qcRow.kodeBarang}` : undefined}
        onClose={() => { if (!busy) { setQcRow(null); setQcForm(null); } }}
        confirmLabel="Simpan QC"
        cancelLabel="Batal"
        onConfirm={() => { const formEl = document.getElementById('inbound-qc-form') as HTMLFormElement | null; formEl?.requestSubmit(); }}
        busy={busy}
        confirmDisabled={qcNeedsNote || !qcAutoStatus}
        maxWidth={760}
      >
        {qcRow && qcForm && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
              <Info label="No PO" value={qcRow.noDokumen} />
              <Info label="Supplier" value={qcRow.supplier || '-'} />
              <Info label="SKU" value={qcRow.kodeBarang} />
              <Info label="Nama Produk" value={qcRow.namaBarang || '-'} />
              <Info label="Qty Diterima saat ini" value={`${fmtNum(qcQtyDiterima)} unit`} />
              <Info label="Harga Satuan (Rp)" value={fmtRupiah(qcRow.hargaSatuan)} />
            </div>

            <form id="inbound-qc-form" onSubmit={handleQcSubmit} style={formGrid}>
              <Field label="Tanggal Terima"><input style={inputStyle} type="date" value={qcForm.tanggal} onChange={(e) => setQcForm({ ...qcForm, tanggal: e.target.value })} /></Field>
              {qcRowStatus === 'PENDING_QC' && (
                <Field label="Qty Diterima"><input style={inputStyle} type="number" step="any" min={0} value={qcForm.qtyDiterima} onChange={(e) => setQcForm({ ...qcForm, qtyDiterima: e.target.value })} required /></Field>
              )}
              <Field label="Qty Lolos QC"><input style={inputStyle} type="number" step="any" min={0} value={qcForm.qtyLolosQc} onChange={(e) => setQcForm({ ...qcForm, qtyLolosQc: e.target.value })} required /></Field>
              <Field label="Qty Reject"><input style={inputStyle} type="number" step="any" min={0} value={qcForm.qtyReject} onChange={(e) => setQcForm({ ...qcForm, qtyReject: e.target.value })} /></Field>

              {qcCanSplit && (
                <label style={{ gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', cursor: 'pointer' }}>
                  <input type="checkbox" checked={qcForm.splitQc} onChange={(e) => setQcForm({ ...qcForm, splitQc: e.target.checked })} />
                  Split sisa ke antrean QC
                </label>
              )}
              {qcWillSplit && (
                <div style={{ gridColumn: '1 / -1', padding: '9px 11px', borderRadius: 9, background: 'var(--brand-soft)', border: '1px solid var(--brand-border)', color: 'var(--text-muted)', fontSize: 11.5, lineHeight: 1.55 }}>
                  QC bertahap: <b style={{ color: 'var(--text-main)' }}>{fmtNum(qcProcessed)}</b> unit diproses, sisa <b style={{ color: 'var(--text-main)' }}>{fmtNum(qcQtyDiterima - qcProcessed)}</b> unit tetap di antrean <b style={{ color: 'var(--text-main)' }}>QC &amp; Putaway</b>.
                </div>
              )}
              {!qcWillSplit && Math.abs(qcDiff) > 0.0001 && (
                <div style={{ gridColumn: '1 / -1', padding: '9px 11px', borderRadius: 9, background: 'var(--warning-soft)', border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)', color: 'var(--warning)', fontSize: 11.5, fontWeight: 600, lineHeight: 1.55 }}>
                  {qcDiff < 0 ? `Kurang ${fmtNum(Math.abs(qcDiff))} unit` : `Lebih ${fmtNum(qcDiff)} unit`} dari Qty Diterima saat ini. Qty Diterima akan disinkronkan ke {fmtNum(qcProcessed)} dan <b>Catatan wajib diisi</b>.
                </div>
              )}

              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>Status QC &amp; Putaway (otomatis)</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '9px 11px', borderRadius: 10, border: '1px solid var(--border-subtle)', background: 'var(--surface-muted)' }}>
                  {qcAutoStatus ? (
                    <>
                      <span style={{ fontSize: 11, fontWeight: 800, padding: '3px 9px', borderRadius: 999, background: 'var(--brand-soft)', border: '1px solid var(--brand-border)', color: 'var(--brand-primary)' }}>{qcAutoStatus}</span>
                      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)' }}>{qcAutoStatusLabel}</span>
                    </>
                  ) : (
                    <span style={{ fontSize: 12, color: 'var(--text-subtle)' }}>{qcAutoStatusLabel}</span>
                  )}
                </div>
              </div>
              <Field label="PIC"><input style={inputStyle} value={qcForm.pic} onChange={(e) => setQcForm({ ...qcForm, pic: e.target.value })} placeholder="Nama pemeriksa" /></Field>
              <div style={{ gridColumn: '1 / -1' }}>
                <Field label="Catatan"><textarea style={{ ...inputStyle, minHeight: 70, height: 'auto', resize: 'vertical' }} value={qcForm.catatan} onChange={(e) => setQcForm({ ...qcForm, catatan: e.target.value })} placeholder="Catatan hasil QC (wajib jika ada selisih qty)" /></Field>
              </div>
            </form>
            <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
              RECEIVED dihitung sebagai stok aktif. Status otomatis: lolos tanpa reject → <b>PUTAWAY_COMPLETED</b>; ada reject → <b>PARTIAL</b>/<b>REJECTED</b>. QC dapat memproses sebagian (split) atau menyesuaikan qty diterima (kurang / lebih kirim).
            </div>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={!!rcvRow}
        title="Penerimaan Barang (RCV)"
        description={rcvRow ? `${rcvRow.noDokumen} — ${rcvRow.kodeBarang}` : undefined}
        onClose={() => { if (!busy) { setRcvRow(null); setRcvForm(null); } }}
        confirmLabel="Simpan & Pindah ke QC"
        cancelLabel="Batal"
        onConfirm={() => { const formEl = document.getElementById('inbound-rcv-form') as HTMLFormElement | null; formEl?.requestSubmit(); }}
        busy={busy}
        maxWidth={760}
      >
        {rcvRow && rcvForm && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
              <Info label="No PO" value={rcvRow.noDokumen} />
              <Info label="Supplier" value={rcvRow.supplier || '-'} />
              <Info label="SKU" value={rcvRow.kodeBarang} />
              <Info label="Nama Produk" value={rcvRow.namaBarang || '-'} />
              <Info label="Target Qty PO" value={rcvRow.qtyTarget === null ? '-' : `${fmtNum(rcvRow.qtyTarget)} unit`} />
            </div>

            <form id="inbound-rcv-form" onSubmit={handleRcvSubmit} style={formGrid}>
              <Field label="Qty RCV"><input style={inputStyle} type="number" step="any" min={0} value={rcvForm.qtyDiterima} onChange={(e) => setRcvForm({ ...rcvForm, qtyDiterima: e.target.value })} required /></Field>
              {rcvWillSplit && (
                <div style={{ gridColumn: '1 / -1', padding: '9px 11px', borderRadius: 9, background: 'var(--brand-soft)', border: '1px solid var(--brand-border)', color: 'var(--text-muted)', fontSize: 11.5, lineHeight: 1.55 }}>
                  Pengiriman bertahap: <b style={{ color: 'var(--text-main)' }}>{fmtNum(rcvQtyNum)}</b> unit pindah ke antrean <b style={{ color: 'var(--text-main)' }}>QC</b>, sisa <b style={{ color: 'var(--text-main)' }}>{fmtNum(rcvTargetNum - rcvQtyNum)}</b> unit tetap di antrean <b style={{ color: 'var(--text-main)' }}>RCV</b>.
                </div>
              )}
              <Field label="Tanggal Terima"><input style={inputStyle} type="date" value={rcvForm.tanggal} onChange={(e) => setRcvForm({ ...rcvForm, tanggal: e.target.value })} required /></Field>
              <Field label="Status">
                <select style={inputStyle} value={rcvForm.statusQc} onChange={(e) => setRcvForm({ ...rcvForm, statusQc: e.target.value })}>
                  <option value="RECEIVED">RECEIVED (lanjut ke QC)</option>
                  <option value="PENDING_QC">PENDING_QC (tahan di RCV)</option>
                </select>
              </Field>
              <div style={{ gridColumn: '1 / -1' }}>
                <Field label="Catatan"><textarea style={{ ...inputStyle, minHeight: 70, height: 'auto', resize: 'vertical' }} value={rcvForm.catatan} onChange={(e) => setRcvForm({ ...rcvForm, catatan: e.target.value })} placeholder="Catatan penerimaan (opsional)" /></Field>
              </div>
            </form>
            <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
              Menyimpan dengan status <b>RECEIVED</b> tidak menambah stok. Stok bertambah setelah QC selesai (PASSED).
            </div>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={!!quick}
        title={quick?.mode === 'putaway' ? 'Selesai Putaway' : 'Pindahkan ke Karantina'}
        description={quick ? `${quick.row.noDokumen} — ${quick.row.kodeBarang} ${quick.row.namaBarang ? `(${quick.row.namaBarang})` : ''}` : undefined}
        onClose={() => { if (!busy) setQuick(null); }}
        confirmLabel={quick?.mode === 'putaway' ? 'Konfirmasi Selesai Putaway' : 'Konfirmasi Karantina'}
        cancelLabel="Batal"
        onConfirm={() => void submitQuickAction()}
        busy={busy}
      >
        {quick && (
          <div style={{ display: 'grid', gap: 10, fontSize: 13, color: 'var(--text-muted)' }}>
            <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
              {quick.mode === 'putaway'
                ? 'Status akan diubah menjadi PASSED. Qty lolos QC akan memakai nilai lolos QC yang ada (atau qty diterima/target bila kosong).'
                : 'Status akan diubah menjadi REJECTED dan qty reject akan diset ke qty diterima/target.'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
              <Info label="Qty Diterima" value={fmtNum(Number(quick.row.qtyDiterima) || Number(quick.row.qtyTarget ?? 0))} />
              <Info label="Qty Lolos QC Saat Ini" value={fmtNum(Number(quick.row.qtyLolosQc || 0))} />
              <Info label="Qty Reject Saat Ini" value={fmtNum(Number(quick.row.qtyReject || 0))} />
            </div>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={batchOpen}
        title="Putaway Complete Semua"
        description="Selesaikan putaway massal untuk seluruh baris antrean QC & Putaway yang valid."
        confirmLabel={batchBusy ? 'Memproses...' : 'Konfirmasi Putaway Complete Semua'}
        cancelLabel="Batal"
        busy={batchBusy}
        confirmDisabled={batchBusy || batchCandidates.length === 0}
        onClose={() => { if (!batchBusy) setBatchOpen(false); }}
        onConfirm={() => void submitBatchPutawayComplete()}
      >
        <div style={{ display: 'grid', gap: 10, fontSize: 13, color: 'var(--text-muted)' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
            Tanggal Putaway
            <input type="date" style={inputStyle} value={batchTanggal} onChange={(e) => setBatchTanggal(e.target.value)} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
            No. PO (Opsional)
            <select style={inputStyle} value={batchNomorPo} onChange={(e) => setBatchNomorPo(e.target.value)}>
              <option value="">Semua No. PO</option>
              {batchPoOptions.map((po) => (
                <option key={po} value={po}>{po}</option>
              ))}
            </select>
          </label>
          <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
            Akan diproses: <b style={{ color: 'var(--text-main)' }}>{batchCandidates.length}</b> baris antrean QC &amp; Putaway
            {batchNomorPo ? <> untuk No. PO <b style={{ color: 'var(--text-main)' }}>{batchNomorPo}</b></> : null}
            {qcQuery.trim() ? <> sesuai pencarian <b style={{ color: 'var(--text-main)' }}>&quot;{qcQuery.trim()}&quot;</b></> : null}.
          </div>
          {batchScopedQueue.length > 200 && (
            <div style={{ fontSize: 11.5, color: '#D97706', fontWeight: 600 }}>
              Antrean aktif berisi {batchScopedQueue.length} baris; maksimal 200 baris pertama diproses per permintaan.
            </div>
          )}
          <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)', fontSize: 12, lineHeight: 1.55 }}>
            Hanya baris berstatus <b>RECEIVED</b> / <b>PENDING_PUTAWAY</b> dengan Qty Diterima &gt; 0 yang diubah menjadi <b>PUTAWAY_COMPLETED</b>.
            Baris lain (PENDING_QC, PASSED, PARTIAL, REJECTED, PUTAWAY_COMPLETED) akan dilewati.
            Qty Lolos QC dipertahankan bila sudah &gt; 0; jika 0 diisi dari sisa setelah reject. Realisasi PO disinkronkan.
          </div>
        </div>
      </DialogModal>

      <DialogModal
        open={rcvBatchOpen}
        title="Putaway Complete Semua (RCV)"
        description="Selesaikan semua baris antrean RCV (PENDING_QC) menjadi PUTAWAY_COMPLETED."
        confirmLabel={rcvBatchBusy ? 'Memproses...' : 'Konfirmasi Putaway Complete Semua'}
        cancelLabel="Batal"
        busy={rcvBatchBusy}
        confirmDisabled={rcvBatchBusy || rcvScopedQueue.length === 0}
        onClose={() => { if (!rcvBatchBusy) setRcvBatchOpen(false); }}
        onConfirm={() => void submitRcvBatchPutawayComplete()}
      >
        <div style={{ display: 'grid', gap: 10, fontSize: 13, color: 'var(--text-muted)' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
            Tanggal Putaway
            <input type="date" style={inputStyle} value={rcvBatchTanggal} onChange={(e) => setRcvBatchTanggal(e.target.value)} />
          </label>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
            No. PO (Opsional)
            <select style={inputStyle} value={rcvBatchNomorPo} onChange={(e) => setRcvBatchNomorPo(e.target.value)}>
              <option value="">Semua No. PO</option>
              {rcvPoOptions.map((po) => (
                <option key={po} value={po}>{po}</option>
              ))}
            </select>
          </label>
          <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
            Akan diselesaikan ke <b style={{ color: 'var(--text-main)' }}>PUTAWAY_COMPLETED</b>: <b style={{ color: 'var(--text-main)' }}>{rcvScopedQueue.length}</b> baris antrean RCV
            {rcvBatchNomorPo ? <> untuk No. PO <b style={{ color: 'var(--text-main)' }}>{rcvBatchNomorPo}</b></> : null}
            {rcvQuery.trim() ? <> sesuai pencarian <b style={{ color: 'var(--text-main)' }}>&quot;{rcvQuery.trim()}&quot;</b></> : null}.
          </div>
          {rcvScopedQueue.length > 200 && (
            <div style={{ fontSize: 11.5, color: '#D97706', fontWeight: 600 }}>
              Antrean RCV berisi {rcvScopedQueue.length} baris; maksimal 200 baris pertama diproses per permintaan.
            </div>
          )}
          <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)', fontSize: 12, lineHeight: 1.55 }}>
            Baris <b>PENDING_QC</b> dengan Qty Diterima 0 akan memakai <b>Qty Target</b> bila &gt; 0. Qty Lolos QC diisi dari sisa setelah reject bila masih 0.
            Realisasi PO disinkronkan dan data stock opname tidak diubah.
          </div>
        </div>
      </DialogModal>

      <DialogModal
        open={receivedOpen}
        title="Received Semua"
        description="Ubah semua item yang belum RECEIVED/PUTAWAY_COMPLETED sesuai filter aktif menjadi RECEIVED."
        confirmLabel={receivedBusy ? 'Memproses...' : 'Konfirmasi Received Semua'}
        cancelLabel="Batal"
        busy={receivedBusy}
        onClose={() => { if (!receivedBusy) setReceivedOpen(false); }}
        onConfirm={() => void submitBulkReceived()}
      >
        <div style={{ display: 'grid', gap: 10, fontSize: 13, color: 'var(--text-muted)' }}>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
            No. PO (Opsional)
            <select style={inputStyle} value={receivedNomorPo} onChange={(e) => setReceivedNomorPo(e.target.value)}>
              <option value="">Semua No. PO</option>
              {bulkPoOptions.map((po) => (
                <option key={po} value={po}>{po}</option>
              ))}
            </select>
          </label>
          <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
            {hubView === 'rcv' && receivedScopedEstimate !== null ? (
              <>Akan diproses: <b style={{ color: 'var(--text-main)' }}>{receivedScopedEstimate}</b> baris antrean RCV</>
            ) : (
              <>Akan diproses: seluruh baris belum diterima</>
            )}
            {receivedNomorPo ? <> untuk No. PO <b style={{ color: 'var(--text-main)' }}>{receivedNomorPo}</b></> : null}
            {bulkActiveQuery.trim() ? <> sesuai pencarian <b style={{ color: 'var(--text-main)' }}>&quot;{bulkActiveQuery.trim()}&quot;</b></> : null}
            {(fromDate || toDate) ? <> pada rentang tanggal aktif</> : null}.
          </div>
          <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)', fontSize: 12, lineHeight: 1.55 }}>
            Hanya baris <b>PENDING_QC</b> / <b>PENDING_PUTAWAY</b> yang diubah menjadi <b>RECEIVED</b>.
            Baris <b>RECEIVED</b>, <b>PASSED</b>, <b>PARTIAL</b>, <b>REJECTED</b>, dan <b>PUTAWAY_COMPLETED</b> dilewati.
            Qty Diterima 0 memakai Qty Target bila &gt; 0; realisasi PO disinkronkan. Maksimal 200 baris per permintaan.
          </div>
        </div>
      </DialogModal>

      <ImportModal
        open={importOpen}
        title="Import Penerimaan Barang"
        description="Upload CSV/XLSX penerimaan barang. Semua baris dibuat dengan status PENDING_QC (belum menambah stok)."
        templateName="template_import_inbound"
        templateHeaders={['tanggal_terima', 'no_po', 'supplier', 'kode_barang', 'qty_terima', 'catatan']}
        templateRows={[[todayWitaIso(), 'PO-001', 'Supplier A', 'SKU-001', 10, 'Contoh']]}
        onClose={() => setImportOpen(false)}
        onImport={onImport}
      />
    </section>
  );
}

function BulkActionDropdown({
  color,
  open,
  containerRef,
  disabled,
  putawayDisabled,
  onToggle,
  onReceivedSemua,
  onPutawaySemua,
}: {
  color: string;
  open: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  disabled?: boolean;
  putawayDisabled?: boolean;
  onToggle: () => void;
  onReceivedSemua: () => void;
  onPutawaySemua: () => void;
}) {
  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <button
        type="button"
        style={buttonPrimary(color)}
        onClick={onToggle}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Aksi massal Inbound (khusus SPV/SUPERVISOR/HOD)"
      >
        Aksi Massal ▾
      </button>
      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute',
            right: 0,
            top: 'calc(100% + 6px)',
            zIndex: 60,
            minWidth: 240,
            display: 'grid',
            gap: 4,
            padding: 6,
            borderRadius: 12,
            background: 'var(--surface)',
            border: '1px solid var(--border-strong)',
            boxShadow: '0 12px 30px rgba(15, 23, 42, 0.16)',
          }}
        >
          <button
            type="button"
            role="menuitem"
            disabled={disabled}
            onClick={onReceivedSemua}
            style={bulkMenuItemStyle}
          >
            Received Semua
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!!disabled || !!putawayDisabled}
            onClick={onPutawaySemua}
            style={bulkMenuItemStyle}
          >
            Putaway Completed Semua
          </button>
        </div>
      )}
    </div>
  );
}

const bulkMenuItemStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-start',
  width: '100%',
  padding: '9px 12px',
  borderRadius: 8,
  border: 'none',
  background: 'transparent',
  color: 'var(--text-main)',
  fontSize: 12.5,
  fontWeight: 700,
  textAlign: 'left',
  cursor: 'pointer',
};

function QueueCard({
  left,
  stats,
  statusPill,
  actions,
  onOpen,
  disabled,
}: {
  left: React.ReactNode;
  stats?: React.ReactNode;
  statusPill?: React.ReactNode;
  actions?: React.ReactNode;
  onOpen?: () => void;
  disabled?: boolean;
}) {
  const clickable = !!onOpen && !disabled;
  return (
    <div
      onClick={clickable ? onOpen : undefined}
      role={onOpen ? 'button' : undefined}
      tabIndex={clickable ? 0 : undefined}
      onKeyDown={clickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen?.(); } } : undefined}
      style={{
        ...panel,
        background: 'var(--surface-muted)',
        boxShadow: 'none',
        padding: '12px 14px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        flexWrap: 'wrap',
        cursor: clickable ? 'pointer' : 'default',
        opacity: disabled ? 0.7 : 1,
      }}
    >
      <div style={{ minWidth: 0, flex: '1 1 260px' }}>{left}</div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        {stats}
        {statusPill}
        {actions ? (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }} onClick={(e) => e.stopPropagation()}>
            {actions}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function QueueStat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div style={{ textAlign: 'right' }}>
      <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.05em', color: 'var(--text-subtle)' }}>{label}</div>
      <div style={{ marginTop: 2, fontSize: 16, fontWeight: 800, color: color || 'var(--text-main)', fontVariantNumeric: 'tabular-nums' }}>{value}</div>
    </div>
  );
}

function NoticeBanner({ children, onClose, tone = 'success' }: { children: React.ReactNode; onClose?: () => void; tone?: 'success' | 'error' }) {
  const isError = tone === 'error';
  const toneColor = isError ? 'var(--danger)' : 'var(--success)';
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 12px', borderRadius: 10, background: isError ? 'var(--danger-soft)' : 'var(--success-soft)', border: '1px solid color-mix(in srgb, ' + toneColor + ' 35%, transparent)', color: toneColor, fontSize: 12, fontWeight: 600, marginBottom: 12 }}>
      <span>{children}</span>
      {onClose ? (
        <button type="button" onClick={onClose} style={{ border: 'none', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 15, lineHeight: 1, padding: 2 }} aria-label="Tutup notifikasi">×</button>
      ) : null}
    </div>
  );
}

function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ border: '1px dashed var(--border-subtle)', borderRadius: 12, padding: '28px 14px', textAlign: 'center', color: 'var(--text-subtle)', fontSize: 12, background: 'var(--surface-muted)' }}>
      {children}
    </div>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
      <div style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 13, color: 'var(--text-main)', fontWeight: 700, whiteSpace: 'pre-wrap' }}>{value}</div>
    </div>
  );
}

const filterLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 };

export type { InboundForm };
