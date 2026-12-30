'use client';

import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';

import { canCountOpname } from '@/lib/opname-access';
import MobileScannerModal from './MobileScannerModal';

type MobileEntity = 'EPIC' | 'GEA';
type MobileTab = 'rcv' | 'qc' | 'so';
type SoFilter = 'uncounted' | 'discrep' | 'counted' | 'all';

type MobileUser = {
  id: number;
  username: string;
  namaLengkap: string;
  role: string;
  warehouseScope?: string;
};

type MobileInboundRow = {
  id: number;
  tanggal: string;
  noDokumen: string;
  supplier: string | null;
  kodeBarang: string;
  namaBarang: string | null;
  qtyDiterima: number;
  qtyLolosQc: number;
  qtyReject: number;
  statusQc: string;
  pic: string | null;
  catatan: string | null;
  pengajuanId: number | null;
  qtyTarget: number | null;
  hargaSatuan: number;
};

type MobileOpnameRow = {
  id: number;
  periode: string;
  tanggalSo: string;
  kodeBarang: string;
  namaBarang: string | null;
  stokSistem: number | null;
  stokFisik: number | null;
  selisih: number | null;
  statusRekonsiliasi: string;
  isCounted: boolean;
  hasDiscrepancy?: boolean;
  pic: string | null;
  picDiscrep?: string | null;
  tanggalDiscrep?: string | null;
};

type MobileProductLookup = {
  kodeBarang: string;
  namaBarang: string;
  satuan: string;
  aktif: boolean;
};

function todayWitaIso(): string {
  return new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined) return '-';
  const value = Number(n);
  if (!Number.isFinite(value)) return '-';
  return value.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}

const FINAL_SO_STATUSES = new Set(['APPROVED', 'REJECTED', 'CANCELLED']);

function isCountedOpnameRow(row: Pick<MobileOpnameRow, 'isCounted' | 'statusRekonsiliasi'>): boolean {
  if (typeof row.isCounted === 'boolean') return row.isCounted;
  return String(row.statusRekonsiliasi || '').trim().toUpperCase() !== 'OPEN';
}

function isDiscrepOpnameRow(row: Pick<MobileOpnameRow, 'statusRekonsiliasi' | 'hasDiscrepancy' | 'picDiscrep'>): boolean {
  const status = String(row.statusRekonsiliasi || '').trim().toUpperCase();
  return status === 'DISCREPANCY' || row.hasDiscrepancy === true || Boolean(row.picDiscrep);
}

function isFinalOpnameStatus(status: string): boolean {
  return FINAL_SO_STATUSES.has(String(status || '').trim().toUpperCase());
}

type MobileOpnameCounts = {
  ALL?: number;
  OPEN?: number;
  PENDING?: number;
  DISCREPANCY?: number;
  APPROVED?: number;
  REJECTED?: number;
  CANCELLED?: number;
  totalAll?: number;
  totalOpen?: number;
  totalPending?: number;
  totalDiscrepancy?: number;
  totalApproved?: number;
  totalRejected?: number;
  totalCancelled?: number;
};

function normalizeSku(value: string | null | undefined): string {
  return String(value || '').trim().toUpperCase();
}

const SO_FILTERS: Array<{ key: SoFilter; label: string }> = [
  { key: 'uncounted', label: 'Belum Dihitung' },
  { key: 'discrep', label: 'Discrep' },
  { key: 'counted', label: 'Sudah Dihitung' },
  { key: 'all', label: 'Semua' },
];

function autoQcStatus(lolos: number, reject: number): { status: string; label: string } | null {
  if (lolos > 0 && reject === 0) return { status: 'PUTAWAY_COMPLETED', label: 'Selesai QC & Putaway Rak' };
  if (lolos > 0 && reject > 0) return { status: 'PARTIAL', label: 'Sebagian Putaway, Sebagian Reject' };
  if (lolos === 0 && reject > 0) return { status: 'REJECTED', label: 'Reject / Karantina' };
  return null;
}

function matchesQuery(row: MobileInboundRow, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return `${row.kodeBarang} ${row.namaBarang || ''} ${row.noDokumen} ${row.supplier || ''}`.toLowerCase().includes(q);
}

function StatusBadge({ status }: { status: string }) {
  const s = String(status || '').toUpperCase();
  const tone = s === 'PENDING_QC' || s === 'PENDING' || s === 'PARTIAL'
    ? { fg: '#B45309', bg: '#FEF3C7', bd: '#FDE68A' }
    : s === 'RECEIVED' || s === 'PENDING_PUTAWAY' || s === 'OPEN'
      ? { fg: '#1D4ED8', bg: '#EFF6FF', bd: '#BFDBFE' }
      : s === 'REJECTED' || s === 'CANCELLED'
        ? { fg: '#B91C1C', bg: '#FEF2F2', bd: '#FECACA' }
        : s === 'DISCREPANCY'
          ? { fg: '#B91C1C', bg: '#FEF2F2', bd: '#FECACA' }
        : s === 'PASSED' || s === 'PUTAWAY_COMPLETED' || s === 'APPROVED'
          ? { fg: '#047857', bg: '#ECFDF5', bd: '#A7F3D0' }
          : { fg: 'var(--text-muted)', bg: 'var(--surface-muted)', bd: 'var(--border-subtle)' };
  return (
    <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: 999, fontSize: 10, fontWeight: 800, letterSpacing: '0.03em', color: tone.fg, background: tone.bg, border: `1px solid ${tone.bd}`, whiteSpace: 'nowrap' }}>
      {s || '-'}
    </span>
  );
}

export default function MobileWmsApp({
  user,
  initialEntity,
  allowedEntities,
}: {
  user: MobileUser;
  initialEntity: MobileEntity;
  allowedEntities: MobileEntity[];
}) {
  const router = useRouter();
  const [entity, setEntity] = useState<MobileEntity>(initialEntity);
  const [tab, setTab] = useState<MobileTab>('rcv');
  const [notice, setNotice] = useState<string | null>(null);

  const [scanOpen, setScanOpen] = useState(false);
  const [scanTarget, setScanTarget] = useState<'header' | 'rcv' | 'qc' | 'so'>('header');

  const [rcvRows, setRcvRows] = useState<MobileInboundRow[]>([]);
  const [qcRows, setQcRows] = useState<MobileInboundRow[]>([]);
  const [soRows, setSoRows] = useState<MobileOpnameRow[]>([]);
  const [soCounts, setSoCounts] = useState<MobileOpnameCounts | null>(null);
  const [soLoading, setSoLoading] = useState(false);
  const [soFilter, setSoFilter] = useState<SoFilter>('uncounted');
  const [soEditingRow, setSoEditingRow] = useState<MobileOpnameRow | null>(null);
  const [soUpdateConfirm, setSoUpdateConfirm] = useState<{ row: MobileOpnameRow; sku: string; qty: number } | null>(null);
  const [rcvLoading, setRcvLoading] = useState(false);
  const [qcLoading, setQcLoading] = useState(false);
  const [rcvQuery, setRcvQuery] = useState('');
  const [qcQuery, setQcQuery] = useState('');

  const [rcvSheet, setRcvSheet] = useState<MobileInboundRow | null>(null);
  const [rcvQty, setRcvQty] = useState('');
  const [rcvNote, setRcvNote] = useState('');

  const [qcSheet, setQcSheet] = useState<MobileInboundRow | null>(null);
  const [qcLolos, setQcLolos] = useState('');
  const [qcReject, setQcReject] = useState('0');
  const [qcSplit, setQcSplit] = useState(true);
  const [qcNote, setQcNote] = useState('');

  const [soSku, setSoSku] = useState('');
  const [soQty, setSoQty] = useState('');
  const [soReason, setSoReason] = useState('');
  const [soProduct, setSoProduct] = useState<MobileProductLookup | null>(null);
  const [soLookupLoading, setSoLookupLoading] = useState(false);
  const [soLookupError, setSoLookupError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [soError, setSoError] = useState<string | null>(null);

  const apiBase = `/api/warehouse/${entity.toLowerCase()}`;
  const canCountSo = canCountOpname(user.role);

  useEffect(() => {
    try {
      const mode = window.localStorage.getItem('wms.color.mode');
      if (mode === 'dark' || mode === 'light') document.documentElement.setAttribute('data-color-mode', mode);
    } catch {
      /* ignore */
    }
  }, []);

  const fetchJson = useCallback(async (url: string, init?: RequestInit) => {
    const res = await fetch(url, { cache: 'no-store', ...init });
    if (res.status === 401) {
      router.replace('/login?next=/m');
      throw new Error('Sesi habis. Silakan login kembali.');
    }
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.ok) {
      const err = new Error(json?.error || 'Permintaan gagal.') as Error & {
        status?: number;
        code?: string;
        existingId?: number;
        stokFisik?: number | null;
      };
      err.status = res.status;
      if (typeof json?.code === 'string') err.code = json.code;
      if (json?.existingId !== undefined && json?.existingId !== null) err.existingId = Number(json.existingId);
      if (json?.stokFisik !== undefined && json?.stokFisik !== null) err.stokFisik = Number(json.stokFisik);
      throw err;
    }
    return json;
  }, [router]);

  const loadRcv = useCallback(async () => {
    setRcvLoading(true);
    try {
      const json = await fetchJson(`${apiBase}/inbound?status=PENDING_QC&limit=200`);
      setRcvRows(Array.isArray(json.rows) ? (json.rows as MobileInboundRow[]) : []);
    } catch (e: any) {
      setNotice(e?.message || 'Gagal memuat antrean RCV.');
    } finally {
      setRcvLoading(false);
    }
  }, [apiBase, fetchJson]);

  const loadQc = useCallback(async () => {
    setQcLoading(true);
    try {
      const [received, putaway] = await Promise.all([
        fetchJson(`${apiBase}/inbound?status=RECEIVED&limit=200`),
        fetchJson(`${apiBase}/inbound?status=PENDING_PUTAWAY&limit=200`),
      ]);
      const byId = new Map<number, MobileInboundRow>();
      for (const r of [...(received.rows || []), ...(putaway.rows || [])] as MobileInboundRow[]) byId.set(Number(r.id), r);
      setQcRows(Array.from(byId.values()));
    } catch (e: any) {
      setNotice(e?.message || 'Gagal memuat antrean QC.');
    } finally {
      setQcLoading(false);
    }
  }, [apiBase, fetchJson]);

  const loadSoHistory = useCallback(async () => {
    setSoLoading(true);
    try {
      const periode = todayWitaIso().slice(0, 7);
      const first = await fetchJson(`${apiBase}/opname?periode=${periode}&pageSize=200&page=1`);
      let allRows: MobileOpnameRow[] = Array.isArray(first.rows) ? (first.rows as MobileOpnameRow[]) : [];
      const totalPages = Math.max(1, Number(first.pagination?.totalPages ?? 1));
      if (totalPages > 1) {
        const pages = await Promise.all(
          Array.from({ length: Math.min(totalPages - 1, 19) }, (_, i) => fetchJson(`${apiBase}/opname?periode=${periode}&pageSize=200&page=${i + 2}`))
        );
        for (const pageJson of pages) {
          if (Array.isArray(pageJson.rows)) allRows = allRows.concat(pageJson.rows as MobileOpnameRow[]);
        }
      }
      setSoRows(allRows);
      setSoCounts((first.counts as MobileOpnameCounts | undefined) ?? null);
    } catch (e: any) {
      setNotice(e?.message || 'Gagal memuat perintah opname.');
    } finally {
      setSoLoading(false);
    }
  }, [apiBase, fetchJson]);

  useEffect(() => {
    void loadRcv();
    void loadQc();
    void loadSoHistory();
  }, [loadRcv, loadQc, loadSoHistory]);

  useEffect(() => {
    const sku = soSku.trim();
    if (!sku) {
      setSoProduct(null);
      setSoLookupError(null);
      setSoLookupLoading(false);
      return;
    }

    setSoProduct(null);
    setSoLookupError(null);
    setSoLookupLoading(true);

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`${apiBase}/stock/${encodeURIComponent(sku)}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (res.status === 401) {
          router.replace('/login?next=/m');
          throw new Error('Sesi habis. Silakan login kembali.');
        }
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(json?.error || 'SKU tidak ditemukan');
        setSoProduct({
          kodeBarang: String(json?.kodeBarang || sku),
          namaBarang: String(json?.namaBarang || ''),
          satuan: String(json?.satuan || ''),
          aktif: Boolean(json?.aktif),
        });
      } catch (e: any) {
        if (e?.name === 'AbortError') return;
        setSoProduct(null);
        setSoLookupError(e?.message || 'SKU tidak ditemukan');
      } finally {
        if (!controller.signal.aborted) setSoLookupLoading(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [soSku, apiBase, router]);

  const filteredRcv = useMemo(() => rcvRows.filter((r) => matchesQuery(r, rcvQuery)), [rcvRows, rcvQuery]);
  const filteredQc = useMemo(() => qcRows.filter((r) => matchesQuery(r, qcQuery)), [qcRows, qcQuery]);

  const rcvTarget = Number(rcvSheet?.qtyTarget ?? 0);
  const rcvQtyNum = Number(rcvQty || 0);
  const rcvWillSplit = !!rcvSheet && rcvQtyNum > 0 && rcvTarget > 0 && rcvQtyNum < rcvTarget;

  const qcQtyDiterima = Number(qcSheet?.qtyDiterima ?? 0);
  const qcProcessed = Number(qcLolos || 0) + Number(qcReject || 0);
  const qcCanSplit = !!qcSheet && qcProcessed > 0 && qcProcessed < qcQtyDiterima;
  const qcWillSplit = qcCanSplit && qcSplit;
  const qcDiff = qcProcessed - qcQtyDiterima;
  const qcAdjusted = !!qcSheet && !qcWillSplit && Math.abs(qcDiff) > 0.0001;
  const qcAuto = autoQcStatus(Number(qcLolos || 0), Number(qcReject || 0));
  const qcNeedsNote = qcAdjusted && !qcNote.trim();

  const soUncountedCount = soCounts?.OPEN ?? soRows.filter((r) => !isCountedOpnameRow(r)).length;
  const soDiscrepCount = soCounts?.DISCREPANCY ?? soRows.filter((r) => isDiscrepOpnameRow(r)).length;
  const soCountedRaw = soCounts
    ? Math.max(0, Number(soCounts.ALL ?? 0) - Number(soCounts.OPEN ?? 0))
    : soRows.filter((r) => isCountedOpnameRow(r)).length;
  const soCountedCount = Math.max(0, soCountedRaw - soDiscrepCount);
  const filteredSoRows = useMemo(() => soRows.filter((r) => {
    const counted = isCountedOpnameRow(r);
    if (soFilter === 'discrep') return isDiscrepOpnameRow(r);
    if (soFilter === 'counted') return counted && !isDiscrepOpnameRow(r);
    if (soFilter === 'uncounted') return !counted;
    return true;
  }), [soRows, soFilter]);

  function switchEntity(next: MobileEntity) {
    if (next === entity) return;
    setEntity(next);
    setNotice(null);
    setSoEditingRow(null);
    setSoUpdateConfirm(null);
    setSoSku('');
    setSoQty('');
    setSoError(null);
    router.replace(`/m?entity=${next}`, { scroll: false });
  }

  function openScanner(target: 'header' | 'rcv' | 'qc' | 'so') {
    setScanTarget(target);
    setScanOpen(true);
  }

  function handleScanResult(text: string) {
    const value = String(text || '').trim();
    setScanOpen(false);
    const target = scanTarget === 'header' ? tab : scanTarget;
    if (target === 'rcv') setRcvQuery(value);
    else if (target === 'qc') setQcQuery(value);
    else if (!soEditingRow) setSoSku(value);
  }

  function startSoCount(r: MobileOpnameRow) {
    if (!canCountSo) return;
    const status = String(r.statusRekonsiliasi || '').trim().toUpperCase();
    if (isFinalOpnameStatus(status)) return;
    const isDiscrep = isDiscrepOpnameRow(r);
    if (isCountedOpnameRow(r) && !isDiscrep) return;
    setNotice(null);
    setSoError(null);
    setSoUpdateConfirm(null);
    setSoEditingRow(r);
    setSoSku(r.kodeBarang);
    setSoQty('');
    setSoReason('');
  }

  function cancelSoEdit() {
    setSoEditingRow(null);
    setSoUpdateConfirm(null);
    setSoSku('');
    setSoQty('');
    setSoReason('');
    setSoError(null);
  }

  function openRcvSheet(r: MobileInboundRow) {
    setSheetError(null);
    setRcvSheet(r);
    setRcvQty(String(r.qtyTarget ?? r.qtyDiterima ?? 0));
    setRcvNote('');
  }

  function openQcSheet(r: MobileInboundRow) {
    setSheetError(null);
    setQcSheet(r);
    setQcLolos(String(r.qtyDiterima ?? 0));
    setQcReject('0');
    setQcSplit(true);
    setQcNote('');
  }

  async function saveRcv() {
    if (!rcvSheet) return;
    const qty = Number(rcvQty);
    if (!Number.isFinite(qty) || qty <= 0) { setSheetError('Qty RCV harus lebih dari 0.'); return; }
    setSaving(true);
    setSheetError(null);
    try {
      await fetchJson(`${apiBase}/inbound`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: rcvSheet.id,
          tanggal: todayWitaIso(),
          qtyDiterima: qty,
          qtyLolosQc: 0,
          qtyReject: 0,
          statusQc: 'RECEIVED',
          pic: user.namaLengkap || user.username,
          catatan: rcvNote,
          splitRemainder: rcvWillSplit,
        }),
      });
      setNotice(rcvWillSplit
        ? `RCV ${fmtNum(qty)} tersimpan. Sisa ${fmtNum(rcvTarget - qty)} tetap di antrean RCV.`
        : `RCV ${fmtNum(qty)} tersimpan dan masuk antrean QC.`);
      setRcvSheet(null);
      await Promise.all([loadRcv(), loadQc()]);
    } catch (e: any) {
      setSheetError(e?.message || 'Gagal menyimpan RCV.');
    } finally {
      setSaving(false);
    }
  }

  async function saveQc() {
    if (!qcSheet || !qcAuto) return;
    if (qcNeedsNote) { setSheetError('Catatan wajib diisi saat qty disesuaikan (kurang / lebih kirim).'); return; }
    setSaving(true);
    setSheetError(null);
    try {
      await fetchJson(`${apiBase}/inbound`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: qcSheet.id,
          tanggal: todayWitaIso(),
          qtyDiterima: qcQtyDiterima,
          qtyLolosQc: Number(qcLolos || 0),
          qtyReject: Number(qcReject || 0),
          statusQc: qcAuto.status,
          pic: user.namaLengkap || user.username,
          catatan: qcNote,
          splitQcRemainder: qcWillSplit,
          allowQtyAdjustment: qcAdjusted,
        }),
      });
      setNotice(qcWillSplit
        ? `QC ${fmtNum(qcProcessed)} tersimpan. Sisa ${fmtNum(qcQtyDiterima - qcProcessed)} tetap di antrean QC.`
        : `QC ${fmtNum(qcProcessed)} tersimpan (${qcAuto.status}).`);
      setQcSheet(null);
      await Promise.all([loadQc(), loadRcv()]);
    } catch (e: any) {
      setSheetError(e?.message || 'Gagal menyimpan QC.');
    } finally {
      setSaving(false);
    }
  }

  async function finishSoSaved(message: string) {
    setNotice(message);
    setSoUpdateConfirm(null);
    setSoEditingRow(null);
    setSoSku('');
    setSoQty('');
    setSoReason('');
    setSoError(null);
    await loadSoHistory();
  }

  async function patchSoCount(rowId: number, skuLabel: string, qty: number, updated = false, alasanSelisih?: string) {
    const body: Record<string, unknown> = { id: rowId, action: 'EDIT', stokFisik: qty };
    const reason = String(alasanSelisih || '').trim();
    if (reason) body.alasanSelisih = reason;
    await fetchJson(`${apiBase}/opname`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    await finishSoSaved(`Hasil hitung fisik ${skuLabel} ${updated ? 'diperbarui' : 'tersimpan'} (PENDING - menunggu review).`);
  }

  async function saveSo() {
    const sku = soSku.trim();
    const qty = Number(soQty);
    setSoError(null);
    if (!canCountSo) { setSoError('Role Anda tidak dapat menghitung fisik stock opname.'); return; }
    if (!sku) { setSoError('SKU wajib diisi (scan atau ketik manual).'); return; }
    if (soQty.trim() === '' || !Number.isFinite(qty) || qty < 0) { setSoError('Stok fisik hitungan tidak valid.'); return; }
    setSaving(true);
    try {
      if (soEditingRow) {
        const reason = isDiscrepOpnameRow(soEditingRow) ? soReason : '';
        await patchSoCount(soEditingRow.id, sku, qty, isDiscrepOpnameRow(soEditingRow), reason);
        return;
      }

      const skuKey = normalizeSku(sku);
      const matching = soRows
        .filter((r) => normalizeSku(r.kodeBarang) === skuKey)
        .sort((a, b) => Number(b.id) - Number(a.id));
      const openRow = matching.find((r) => String(r.statusRekonsiliasi || '').trim().toUpperCase() === 'OPEN');
      const discrepRow = matching.find((r) => String(r.statusRekonsiliasi || '').trim().toUpperCase() === 'DISCREPANCY');
      const pendingRow = matching.find((r) => String(r.statusRekonsiliasi || '').trim().toUpperCase() === 'PENDING');
      const finalRow = matching.find((r) => FINAL_SO_STATUSES.has(String(r.statusRekonsiliasi || '').trim().toUpperCase()));

      if (openRow) {
        await patchSoCount(openRow.id, sku, qty);
        return;
      }
      if (discrepRow) {
        // Item discrep: minta staff isi alasan saat hitung ulang (jika belum diisi, tetap boleh simpan fisik).
        await patchSoCount(discrepRow.id, sku, qty, true, soReason);
        return;
      }
      if (pendingRow) {
        setSoUpdateConfirm({ row: pendingRow, sku, qty });
        return;
      }
      if (finalRow) {
        setSoError(`SKU ${sku} sudah direview SPV dan tidak bisa diubah dari mobile.`);
        return;
      }

      try {
        await fetchJson(`${apiBase}/opname`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kodeBarang: sku, stokFisik: qty, mode: 'count' }),
        });
        await finishSoSaved(`Hasil hitung fisik ${sku} tersimpan (PENDING - menunggu review).`);
      } catch (postErr: any) {
        if (postErr?.code === 'ALREADY_COUNTED' && Number.isFinite(Number(postErr?.existingId))) {
          const existingId = Number(postErr.existingId);
          const previousFisik = postErr?.stokFisik !== undefined && postErr?.stokFisik !== null && Number.isFinite(Number(postErr.stokFisik))
            ? Number(postErr.stokFisik)
            : null;
          setSoUpdateConfirm({
            row: {
              id: existingId,
              periode: todayWitaIso().slice(0, 7),
              tanggalSo: todayWitaIso(),
              kodeBarang: sku,
              namaBarang: soProduct?.namaBarang ?? null,
              stokSistem: null,
              stokFisik: previousFisik,
              selisih: null,
              statusRekonsiliasi: 'PENDING',
              isCounted: true,
              pic: null,
            },
            sku,
            qty,
          });
          return;
        }
        setSoError(postErr?.message || 'Gagal menyimpan hasil opname.');
      }
    } catch (e: any) {
      setSoError(e?.message || 'Gagal menyimpan hasil opname.');
    } finally {
      setSaving(false);
    }
  }

  async function confirmSoUpdate() {
    if (!soUpdateConfirm) return;
    const { row, sku, qty } = soUpdateConfirm;
    setSaving(true);
    setSoError(null);
    try {
      await patchSoCount(row.id, sku, qty, true, isDiscrepOpnameRow(row) ? soReason : '');
    } catch (e: any) {
      setSoError(e?.message || 'Gagal memperbarui hasil hitung opname.');
    } finally {
      setSaving(false);
    }
  }

  async function handleLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } catch {
      /* tetap arahkan ke halaman login mobile */
    } finally {
      router.replace('/login?next=/m');
      router.refresh();
      setLoggingOut(false);
    }
  }

  return (
    <div data-entity-theme={entity === 'EPIC' ? 'epic' : 'gea'} style={{ minHeight: '100vh', background: 'var(--bg-app)', color: 'var(--text-main)', paddingBottom: 92 }}>
      <header style={{ position: 'sticky', top: 0, zIndex: 40, background: 'var(--surface)', borderTop: '3px solid var(--brand-primary)', borderBottom: '1px solid var(--border-subtle)', padding: '12px 14px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 }}>
            <div style={{ width: 38, height: 38, borderRadius: 11, border: '1px solid var(--brand-border)', background: 'var(--brand-soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, overflow: 'hidden' }}>
              <img
                src={entity === 'EPIC' ? '/images/logo-epic.png' : '/images/logo-gea.png'}
                alt={entity === 'EPIC' ? 'CV EPIC' : 'PT GEA'}
                style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
              />
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                <span style={{ fontSize: 15, fontWeight: 800, letterSpacing: -0.2, whiteSpace: 'nowrap' }}>WMS Mobile</span>
                <span style={{ padding: '2px 8px', borderRadius: 999, fontSize: 9.5, fontWeight: 800, letterSpacing: '0.04em', color: 'var(--brand-primary)', background: 'var(--brand-soft)', border: '1px solid var(--brand-border)', whiteSpace: 'nowrap' }}>
                  {entity === 'EPIC' ? 'CV. EPIC' : 'PT. GEA'}
                </span>
              </div>
              <div style={{ fontSize: 10.5, color: 'var(--text-subtle)', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{user.namaLengkap} · {user.role}</div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 4, flexShrink: 0 }}>
            <button type="button" onClick={() => openScanner('header')} style={{ ...btnGhost, minHeight: 34, padding: '6px 8px', fontSize: 11, color: 'var(--brand-primary)', borderColor: 'var(--brand-border)', background: 'var(--brand-soft)', display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}>
              <ScanIcon size={14} />
              Scan
            </button>
            <a href={`/${entity.toLowerCase()}`} style={{ ...btnGhost, minHeight: 34, padding: '6px 8px', fontSize: 11, textDecoration: 'none', display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap' }}>Desktop</a>
            <button
              type="button"
              onClick={() => void handleLogout()}
              disabled={loggingOut}
              style={{ ...btnGhost, minHeight: 34, padding: '6px 8px', fontSize: 11, color: 'var(--danger)', borderColor: 'color-mix(in srgb, var(--danger) 35%, transparent)', whiteSpace: 'nowrap', opacity: loggingOut ? 0.6 : 1 }}
            >
              {loggingOut ? '...' : 'Logout'}
            </button>
          </div>
        </div>
        {allowedEntities.length > 1 && (
          <div style={{ display: 'flex', gap: 6, marginTop: 10 }}>
            {allowedEntities.map((e) => {
              const active = e === entity;
              return (
                <button key={e} type="button" onClick={() => switchEntity(e)} style={{ flex: 1, padding: '8px 10px', borderRadius: 10, border: `1px solid ${active ? 'var(--brand-primary)' : 'var(--border-strong)'}`, background: active ? 'var(--brand-soft)' : 'var(--surface)', color: active ? 'var(--brand-primary)' : 'var(--text-muted)', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}>
                  {e === 'EPIC' ? 'CV. EPIC' : 'PT. GEA'}
                </button>
              );
            })}
          </div>
        )}
      </header>

      <main style={{ padding: '12px 14px 0', display: 'grid', gap: 12 }}>
        {notice && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '10px 12px', borderRadius: 10, background: 'var(--success-soft)', border: '1px solid color-mix(in srgb, var(--success) 35%, transparent)', color: 'var(--success)', fontSize: 12, fontWeight: 600 }}>
            <span>{notice}</span>
            <button type="button" onClick={() => setNotice(null)} aria-label="Tutup notifikasi" style={{ border: 'none', background: 'transparent', color: 'inherit', fontSize: 16, lineHeight: 1, cursor: 'pointer' }}>×</button>
          </div>
        )}

        {tab === 'rcv' && (
          <>
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={rcvQuery} onChange={(e) => setRcvQuery(e.target.value)} placeholder="Cari SKU / Nama / No PO" style={{ ...mobileInput, flex: 1 }} />
              <button type="button" onClick={() => openScanner('rcv')} aria-label="Scan barcode RCV" style={{ ...btnScan, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><ScanIcon size={20} /></button>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-subtle)', fontWeight: 600 }}>{filteredRcv.length} SKU antrean RCV{rcvLoading ? ' · Memuat…' : ''}</div>
            {filteredRcv.length === 0 ? (
              <EmptyMobile>{rcvLoading ? 'Memuat antrean RCV…' : 'Tidak ada antrean RCV.'}</EmptyMobile>
            ) : filteredRcv.map((r) => (
              <MobileCard key={r.id} onClick={() => openRcvSheet(r)}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 800 }}>{r.kodeBarang} — {r.namaBarang || '-'}</div>
                  <div style={{ marginTop: 3, fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600 }}>PO {r.noDokumen} · {r.supplier || '-'}</div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.05em', color: 'var(--text-subtle)' }}>TARGET</div>
                  <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--brand-primary)', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(r.qtyTarget ?? 0)}</div>
                </div>
              </MobileCard>
            ))}
          </>
        )}

        {tab === 'qc' && (
          <>
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={qcQuery} onChange={(e) => setQcQuery(e.target.value)} placeholder="Cari SKU / Nama / No PO" style={{ ...mobileInput, flex: 1 }} />
              <button type="button" onClick={() => openScanner('qc')} aria-label="Scan barcode QC" style={{ ...btnScan, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><ScanIcon size={20} /></button>
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-subtle)', fontWeight: 600 }}>{filteredQc.length} baris antrean QC{qcLoading ? ' · Memuat…' : ''}</div>
            {filteredQc.length === 0 ? (
              <EmptyMobile>{qcLoading ? 'Memuat antrean QC…' : 'Tidak ada barang di antrean QC & Putaway.'}</EmptyMobile>
            ) : filteredQc.map((r) => (
              <MobileCard key={r.id} onClick={() => openQcSheet(r)}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 800 }}>{r.kodeBarang} — {r.namaBarang || '-'}</div>
                  <div style={{ marginTop: 3, fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600 }}>PO {r.noDokumen} · {r.supplier || '-'}</div>
                  <div style={{ marginTop: 6 }}><StatusBadge status={r.statusQc} /></div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.05em', color: 'var(--text-subtle)' }}>QTY DITERIMA</div>
                  <div style={{ fontSize: 17, fontWeight: 800, color: 'var(--brand-primary)', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(r.qtyDiterima)}</div>
                </div>
              </MobileCard>
            ))}
          </>
        )}

        {tab === 'so' && (
          <>
            {canCountSo ? (
              <>
                <button type="button" onClick={() => openScanner('so')} disabled={!!soEditingRow} style={{ ...btnPrimary, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, opacity: soEditingRow ? 0.6 : 1 }}>
                  <ScanIcon size={17} />
                  Scan Barcode SKU
                </button>

                {soEditingRow && (
                  <div style={{ ...infoBox, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <span>Menghitung Perintah SO <b>#{soEditingRow.id}</b> · {soEditingRow.kodeBarang} — {soEditingRow.namaBarang || '-'}</span>
                    <button type="button" onClick={cancelSoEdit} style={{ ...btnGhost, minHeight: 32, padding: '5px 10px' }}>Batal</button>
                  </div>
                )}

                <div style={{ ...cardStyle, display: 'grid', gap: 10 }}>
                  <label style={mobileLabel}>
                    SKU
                    <input value={soSku} readOnly={!!soEditingRow} onChange={(e) => setSoSku(e.target.value)} placeholder="Scan atau ketik SKU manual" style={{ ...mobileInput, background: soEditingRow ? 'var(--surface-muted)' : 'var(--surface)' }} />
                  </label>
                  <div style={mobileLabel}>
                    <span>Nama Produk</span>
                    <div
                      aria-live="polite"
                      style={{
                        ...mobileInput,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        background: 'var(--surface-muted)',
                        color: soProduct ? 'var(--text-main)' : 'var(--text-subtle)',
                        fontWeight: 600,
                      }}
                    >
                      {soLookupLoading
                        ? 'Mencari produk…'
                        : soProduct
                          ? `${soProduct.namaBarang || '-'}${soProduct.satuan ? ` (${soProduct.satuan})` : ''}`
                          : 'Nama produk muncul otomatis setelah SKU diisi'}
                      {!soLookupLoading && soProduct && !soProduct.aktif ? (
                        <span style={{ fontSize: 10, fontWeight: 800, color: 'var(--warning)', whiteSpace: 'nowrap' }}>NONAKTIF</span>
                      ) : null}
                    </div>
                    {soLookupError ? <span style={{ fontSize: 11, color: 'var(--danger)', fontWeight: 600 }}>{soLookupError}</span> : null}
                  </div>
                  <label style={mobileLabel}>
                    Stok Fisik Hitungan
                    <input value={soQty} onChange={(e) => setSoQty(e.target.value)} inputMode="numeric" type="number" min={0} step="any" placeholder="0" style={mobileInput} />
                  </label>
                  {(() => {
                    const skuKey = normalizeSku(soSku);
                    const matchedDiscrep = soEditingRow
                      ? isDiscrepOpnameRow(soEditingRow)
                      : soRows.some((r) => normalizeSku(r.kodeBarang) === skuKey && isDiscrepOpnameRow(r) && !isFinalOpnameStatus(String(r.statusRekonsiliasi || '')));
                    if (!matchedDiscrep) return null;
                    return (
                      <label style={mobileLabel}>
                        Alasan Selisih / Catatan Temuan (opsional)
                        <textarea
                          value={soReason}
                          onChange={(e) => setSoReason(e.target.value)}
                          rows={3}
                          placeholder="Contoh: barang terselip di rak B2 / kemasan rusak / salah hitung"
                          style={{ ...mobileInput, minHeight: 72, height: 'auto', resize: 'vertical' as const }}
                        />
                      </label>
                    );
                  })()}
                  {soError ? <div style={{ fontSize: 12, color: 'var(--danger)', fontWeight: 600 }}>{soError}</div> : null}
                  <button type="button" onClick={() => void saveSo()} disabled={saving} style={{ ...btnPrimary, opacity: saving ? 0.7 : 1 }}>
                    {saving ? 'Menyimpan…' : soEditingRow ? 'Simpan Hasil Hitung Fisik' : 'Simpan Hasil Opname'}
                  </button>
                  <div style={{ fontSize: 10.5, color: 'var(--text-subtle)' }}>Blind count: stok sistem dan selisih tidak pernah ditampilkan saat penginputan.</div>
                </div>
              </>
            ) : (
              <div style={infoBox}>Role Anda tidak memiliki akses untuk menghitung fisik stock opname. Daftar di bawah hanya menampilkan status perhitungan.</div>
            )}

            <div style={{ ...cardStyle, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '10px 12px' }}>
              <span style={{ fontSize: 12, fontWeight: 800, color: '#B45309', fontVariantNumeric: 'tabular-nums' }}>Belum Dihitung: {soUncountedCount}</span>
              <span style={{ color: 'var(--text-subtle)', fontWeight: 700 }}>|</span>
              <span style={{ fontSize: 12, fontWeight: 800, color: '#DC2626', fontVariantNumeric: 'tabular-nums' }}>Discrep: {soDiscrepCount}</span>
              <span style={{ color: 'var(--text-subtle)', fontWeight: 700 }}>|</span>
              <span style={{ fontSize: 12, fontWeight: 800, color: '#047857', fontVariantNumeric: 'tabular-nums' }}>Sudah Dihitung: {soCountedCount} / {soRows.length}</span>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {SO_FILTERS.map((f) => {
                const active = soFilter === f.key;
                return (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setSoFilter(f.key)}
                    style={{
                      minHeight: 34,
                      padding: '7px 11px',
                      borderRadius: 999,
                      border: `1px solid ${active ? 'var(--brand-primary)' : 'var(--border-strong)'}`,
                      background: active ? 'var(--brand-soft)' : 'var(--surface)',
                      color: active ? 'var(--brand-primary)' : 'var(--text-muted)',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>

            <div style={{ fontSize: 12, fontWeight: 800, color: 'var(--text-main)', marginTop: 4 }}>
              Daftar Perintah SO · {todayWitaIso().slice(0, 7)}{soLoading ? ' · Memuat…' : ''}
            </div>
            {filteredSoRows.length === 0 ? (
              <EmptyMobile>{soLoading ? 'Memuat perintah SO…' : 'Tidak ada perintah SO pada filter ini.'}</EmptyMobile>
            ) : filteredSoRows.map((r) => {
              const status = String(r.statusRekonsiliasi || '').trim().toUpperCase();
              const counted = isCountedOpnameRow(r);
              const isFinal = isFinalOpnameStatus(status);
              const isDiscrep = isDiscrepOpnameRow(r);
              const needsRecount = isDiscrep && !isFinal;
              return (
                <div key={r.id} style={{ ...cardStyle, display: 'grid', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 800 }}>{r.kodeBarang} — {r.namaBarang || '-'}</div>
                      <div style={{ marginTop: 3, fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600 }}>
                        {r.tanggalSo} · {isDiscrep ? `PIC Awal: ${r.pic || '-'}` : `PIC: ${r.pic || '-'}`}
                      </div>
                      {isDiscrep && (
                        <div style={{ marginTop: 2, fontSize: 11, color: '#B91C1C', fontWeight: 700 }}>
                          PIC Discrep: {r.picDiscrep || '-'}
                        </div>
                      )}
                    </div>
                    <StatusBadge status={r.statusRekonsiliasi} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span style={{ display: 'inline-block', padding: '3px 9px', borderRadius: 999, fontSize: 10, fontWeight: 800, color: needsRecount ? '#B91C1C' : counted ? '#047857' : '#B45309', background: needsRecount ? '#FEF2F2' : counted ? '#ECFDF5' : '#FEF3C7', border: `1px solid ${needsRecount ? '#FECACA' : counted ? '#A7F3D0' : '#FDE68A'}` }}>
                      {needsRecount ? 'Perlu Hitung Ulang' : counted ? 'Sudah Dihitung' : 'Belum Dihitung'}
                    </span>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      {counted && !needsRecount && (
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--text-subtle)' }}>FISIK</div>
                          <div style={{ fontSize: 16, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{fmtNum(r.stokFisik)}</div>
                        </div>
                      )}
                      {needsRecount && r.stokFisik !== null && r.stokFisik !== undefined && (
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: 9.5, fontWeight: 700, color: 'var(--text-subtle)' }}>FISIK TERAKHIR</div>
                          <div style={{ fontSize: 16, fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{fmtNum(r.stokFisik)}</div>
                        </div>
                      )}
                      {canCountSo && !isFinal && (!counted || isDiscrep) && (
                        <button type="button" onClick={() => startSoCount(r)} style={{ ...btnPrimary, minHeight: 38, padding: '8px 14px', fontSize: 12, background: isDiscrep ? '#DC2626' : undefined, borderColor: isDiscrep ? '#DC2626' : undefined }}>
                          {isDiscrep ? 'Hitung Ulang' : 'Hitung'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </>
        )}
      </main>

      <nav style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 50, background: 'var(--surface)', borderTop: '2px solid var(--brand-primary)', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, padding: '8px 10px calc(8px + env(safe-area-inset-bottom))' }}>
        {([
          { key: 'rcv' as const, label: 'RCV' },
          { key: 'qc' as const, label: 'QC' },
          { key: 'so' as const, label: 'SO' },
        ]).map((t) => {
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              aria-current={active ? 'page' : undefined}
              style={{ minHeight: 54, borderRadius: 12, border: `1px solid ${active ? 'var(--brand-border)' : 'transparent'}`, background: active ? 'var(--brand-soft)' : 'transparent', color: active ? 'var(--brand-primary)' : 'var(--text-muted)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3, fontSize: 11, fontWeight: 800, letterSpacing: '0.03em', cursor: 'pointer', padding: '6px 4px' }}
            >
              <span aria-hidden style={{ width: 18, height: 3, borderRadius: 999, background: active ? 'var(--brand-primary)' : 'transparent' }} />
              <TabIcon tab={t.key} />
              {t.label}
            </button>
          );
        })}
      </nav>

      <MobileScannerModal open={scanOpen} onClose={() => setScanOpen(false)} onResult={handleScanResult} />

      <BottomSheet
        open={!!rcvSheet}
        title="Input RCV"
        onClose={() => { if (!saving) setRcvSheet(null); }}
      >
        {rcvSheet && (
          <div style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
              <InfoMini label="SKU" value={rcvSheet.kodeBarang} />
              <InfoMini label="Nama Produk" value={rcvSheet.namaBarang || '-'} />
              <InfoMini label="No PO" value={rcvSheet.noDokumen} />
              <InfoMini label="Supplier" value={rcvSheet.supplier || '-'} />
              <InfoMini label="Target Qty PO" value={`${fmtNum(rcvTarget)} unit`} />
            </div>
            <label style={mobileLabel}>
              Qty Diterima (RCV)
              <input value={rcvQty} onChange={(e) => setRcvQty(e.target.value)} inputMode="numeric" type="number" min={0} step="any" style={mobileInput} />
            </label>
            {rcvWillSplit && (
              <div style={infoBox}>
                Split RCV: <b>{fmtNum(rcvQtyNum)}</b> unit masuk antrean QC, sisa <b>{fmtNum(rcvTarget - rcvQtyNum)}</b> tetap di antrean RCV.
              </div>
            )}
            <label style={mobileLabel}>
              Catatan
              <textarea value={rcvNote} onChange={(e) => setRcvNote(e.target.value)} rows={2} placeholder="Opsional" style={{ ...mobileInput, minHeight: 64, height: 'auto', resize: 'vertical' }} />
            </label>
            {sheetError ? <div style={{ fontSize: 12, color: 'var(--danger)', fontWeight: 600 }}>{sheetError}</div> : null}
            <button type="button" onClick={() => void saveRcv()} disabled={saving} style={{ ...btnPrimary, opacity: saving ? 0.7 : 1 }}>{saving ? 'Menyimpan…' : 'Simpan RCV'}</button>
          </div>
        )}
      </BottomSheet>

      <BottomSheet
        open={!!soUpdateConfirm}
        title={soUpdateConfirm ? `SKU ${soUpdateConfirm.sku} sudah dihitung, update penghitungan?` : 'Konfirmasi Update'}
        onClose={() => { if (!saving) { setSoUpdateConfirm(null); setSoError(null); } }}
      >
        {soUpdateConfirm && (
          <div style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
              <InfoMini label="SKU" value={soUpdateConfirm.sku} />
              <InfoMini label="Nama Produk" value={soUpdateConfirm.row.namaBarang || '-'} />
              <InfoMini label="Hitungan Fisik Sebelumnya" value={fmtNum(soUpdateConfirm.row.stokFisik)} />
              <InfoMini label="Hitungan Baru" value={fmtNum(soUpdateConfirm.qty)} />
            </div>
            <div style={infoBox}>
              SKU ini sudah dihitung (PENDING - menunggu review SPV). Data belum berubah sampai Anda menekan <b>Ya, Update</b>.
            </div>
            {soError ? <div style={{ fontSize: 12, color: 'var(--danger)', fontWeight: 600 }}>{soError}</div> : null}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => { if (!saving) { setSoUpdateConfirm(null); setSoError(null); } }}
                disabled={saving}
                style={{ ...btnGhost, minHeight: 44, flex: 1 }}
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => void confirmSoUpdate()}
                disabled={saving}
                style={{ ...btnPrimary, flex: 1, opacity: saving ? 0.7 : 1 }}
              >
                {saving ? 'Menyimpan…' : 'Ya, Update'}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      <BottomSheet
        open={!!qcSheet}
        title="QC & Putaway"
        onClose={() => { if (!saving) setQcSheet(null); }}
      >
        {qcSheet && (
          <div style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 8 }}>
              <InfoMini label="SKU" value={qcSheet.kodeBarang} />
              <InfoMini label="Nama Produk" value={qcSheet.namaBarang || '-'} />
              <InfoMini label="No PO" value={qcSheet.noDokumen} />
              <InfoMini label="Supplier" value={qcSheet.supplier || '-'} />
              <InfoMini label="Qty Diterima" value={`${fmtNum(qcQtyDiterima)} unit`} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <label style={mobileLabel}>
                Qty Lolos QC
                <input value={qcLolos} onChange={(e) => setQcLolos(e.target.value)} inputMode="numeric" type="number" min={0} step="any" style={mobileInput} />
              </label>
              <label style={mobileLabel}>
                Qty Reject
                <input value={qcReject} onChange={(e) => setQcReject(e.target.value)} inputMode="numeric" type="number" min={0} step="any" style={mobileInput} />
              </label>
            </div>

            {qcCanSplit && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: 'var(--text-muted)' }}>
                <input type="checkbox" checked={qcSplit} onChange={(e) => setQcSplit(e.target.checked)} />
                Split sisa ke antrean QC
              </label>
            )}
            {qcWillSplit && (
              <div style={infoBox}>
                QC bertahap: <b>{fmtNum(qcProcessed)}</b> unit diproses, sisa <b>{fmtNum(qcQtyDiterima - qcProcessed)}</b> unit tetap di antrean QC &amp; Putaway.
              </div>
            )}
            {!qcWillSplit && Math.abs(qcDiff) > 0.0001 && (
              <div style={{ ...infoBox, background: 'var(--warning-soft)', border: '1px solid color-mix(in srgb, var(--warning) 35%, transparent)', color: 'var(--warning)' }}>
                {qcDiff < 0 ? `Kurang ${fmtNum(Math.abs(qcDiff))} unit` : `Lebih ${fmtNum(qcDiff)} unit`} dari Qty Diterima. Catatan wajib diisi.
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', padding: '9px 11px', borderRadius: 10, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)' }}>
              <span style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-subtle)' }}>STATUS OTOMATIS</span>
              {qcAuto ? <StatusBadge status={qcAuto.status} /> : <span style={{ fontSize: 11.5, color: 'var(--text-subtle)' }}>Isi Qty Lolos QC / Reject</span>}
              {qcAuto ? <span style={{ fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 600 }}>{qcAuto.label}</span> : null}
            </div>

            <label style={mobileLabel}>
              Catatan {qcAdjusted ? '(wajib)' : ''}
              <textarea value={qcNote} onChange={(e) => setQcNote(e.target.value)} rows={2} placeholder={qcAdjusted ? 'Wajib: jelaskan selisih kurang / lebih kirim' : 'Opsional'} style={{ ...mobileInput, minHeight: 64, height: 'auto', resize: 'vertical' }} />
            </label>
            {sheetError ? <div style={{ fontSize: 12, color: 'var(--danger)', fontWeight: 600 }}>{sheetError}</div> : null}
            <button type="button" onClick={() => void saveQc()} disabled={saving || !qcAuto || qcNeedsNote} style={{ ...btnPrimary, opacity: saving || !qcAuto || qcNeedsNote ? 0.6 : 1 }}>
              {saving ? 'Menyimpan…' : 'Simpan QC'}
            </button>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}

function BottomSheet({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  if (!open) return null;
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 120, background: 'rgba(2, 6, 23, 0.55)', display: 'flex', alignItems: 'flex-end' }} onClick={onClose}>
      <div
        onClick={(e) => e.stopPropagation()}
        style={{ width: '100%', maxHeight: '88vh', overflowY: 'auto', background: 'var(--surface)', borderTopLeftRadius: 20, borderTopRightRadius: 20, border: '1px solid var(--border-subtle)', padding: '16px 16px calc(24px + env(safe-area-inset-bottom))' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>{title}</div>
          <button type="button" onClick={onClose} aria-label="Tutup" style={{ width: 36, height: 36, borderRadius: 999, border: '1px solid var(--border-subtle)', background: 'var(--surface)', color: 'var(--text-muted)', fontSize: 16, cursor: 'pointer' }}>✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function MobileCard({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onClick(); } } : undefined}
      style={{ ...cardStyle, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap', cursor: onClick ? 'pointer' : 'default' }}
    >
      {children}
    </div>
  );
}

function EmptyMobile({ children }: { children: ReactNode }) {
  return (
    <div style={{ border: '1px dashed var(--border-subtle)', borderRadius: 12, padding: '26px 14px', textAlign: 'center', color: 'var(--text-subtle)', fontSize: 12, background: 'var(--surface-muted)' }}>
      {children}
    </div>
  );
}

function InfoMini({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ padding: '8px 10px', borderRadius: 10, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)' }}>
      <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-subtle)' }}>{label}</div>
      <div style={{ marginTop: 2, fontSize: 12.5, fontWeight: 700, color: 'var(--text-main)', wordBreak: 'break-word' }}>{value}</div>
    </div>
  );
}

function ScanIcon({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <path d="M8 8v8" />
      <path d="M12 8v8" />
      <path d="M16 8v8" />
    </svg>
  );
}

function TabIcon({ tab }: { tab: MobileTab }) {
  const common = {
    width: 23,
    height: 23,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 2,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };

  if (tab === 'rcv') {
    // Inbox / paket diterima
    return (
      <svg {...common}>
        <path d="M22 12h-6l-2 3h-4l-2-3H2" />
        <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11Z" />
      </svg>
    );
  }

  if (tab === 'qc') {
    // Clipboard check
    return (
      <svg {...common}>
        <rect x="8" y="2" width="8" height="4" rx="1" />
        <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
        <path d="m9 14 2 2 4-4" />
      </svg>
    );
  }

  // Scan barcode / daftar hitung
  return (
    <svg {...common}>
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <path d="M8 7v10" />
      <path d="M12 7v10" />
      <path d="M17 7v10" />
    </svg>
  );
}

const cardStyle: CSSProperties = { background: 'var(--surface)', border: '1px solid var(--border-subtle)', borderRadius: 14, padding: '12px 14px', boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)' };
const btnPrimary: CSSProperties = { minHeight: 48, borderRadius: 12, border: 'none', background: 'var(--brand-primary)', color: '#FFFFFF', fontSize: 14, fontWeight: 800, cursor: 'pointer', padding: '10px 14px' };
const btnGhost: CSSProperties = { minHeight: 38, borderRadius: 10, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text-muted)', fontSize: 12, fontWeight: 700, cursor: 'pointer', padding: '7px 10px' };
const btnScan: CSSProperties = { width: 48, minHeight: 46, borderRadius: 12, border: '1px solid var(--brand-border)', background: 'var(--brand-soft)', color: 'var(--brand-primary)', fontSize: 18, fontWeight: 800, cursor: 'pointer', flexShrink: 0 };
const mobileInput: CSSProperties = { width: '100%', minHeight: 46, padding: '10px 12px', borderRadius: 12, border: '1px solid var(--border-strong)', background: 'var(--surface)', color: 'var(--text-main)', fontSize: 16, boxSizing: 'border-box', outline: 'none' };
const mobileLabel: CSSProperties = { display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: 'var(--text-muted)' };
const infoBox: CSSProperties = { padding: '9px 11px', borderRadius: 10, background: 'var(--brand-soft)', border: '1px solid var(--brand-border)', color: 'var(--text-muted)', fontSize: 11.5, lineHeight: 1.55 };
