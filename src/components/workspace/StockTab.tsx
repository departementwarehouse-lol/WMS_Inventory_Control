'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import DialogModal from '@/components/ui/DialogModal';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import type { LedgerPayload, LedgerRow, StockItem, WorkspaceSummary, WorkspaceUser, WarehouseEntity } from './types';
import { StatusPill, buttonGhost, inputStyle, kpiGrid, panel, tableStyle, td, th } from './shared';

type ToastTone = 'success' | 'error' | 'info' | 'warning';
type Summary = WorkspaceSummary;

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

function parseCsv(text: string): Array<Record<string, string>> {
  // Simple CSV parser (comma/semicolon, quotes). Good enough for template.
  const rows: string[][] = [];
  let cur: string[] = [];
  let val = '';
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQ) {
      if (ch === '"' && next === '"') { val += '"'; i++; continue; }
      if (ch === '"') { inQ = false; continue; }
      val += ch;
      continue;
    }
    if (ch === '"') { inQ = true; continue; }
    if (ch === ',' || ch === ';') { cur.push(val); val = ''; continue; }
    if (ch === '\n') { cur.push(val); rows.push(cur); cur = []; val = ''; continue; }
    if (ch === '\r') continue;
    val += ch;
  }
  if (val.length > 0 || cur.length > 0) { cur.push(val); rows.push(cur); }
  const clean = rows.filter((r) => r.some((c) => String(c).trim() !== ''));
  if (clean.length === 0) return [];
  const headers = clean[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  return clean.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => { obj[h] = (r[idx] ?? '').trim(); });
    return obj;
  });
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    if (/[",\n;]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };
  const lines = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))];
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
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
}) {
  const manager = canManage(user.role);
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

  const [editOpen, setEditOpen] = useState(false);
  const [editSku, setEditSku] = useState<StockItem | null>(null);
  const [editMin, setEditMin] = useState('');
  const [editHpp, setEditHpp] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  const [importOpen, setImportOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importName, setImportName] = useState('');
  const [importRows, setImportRows] = useState<Array<Record<string, string>>>([]);
  const [importErr, setImportErr] = useState<string | null>(null);

  const [hppOpen, setHppOpen] = useState(false);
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
    { label: 'Total Sisa Stok', value: fmtInt(summary?.totalSisaStok ?? 0), accent: '#0f172a' },
    { label: 'Total Nilai Sisa Stok', value: fmtRupiah(summary?.totalNilaiSisaStok ?? 0), accent: '#047857', hint: summary?.totalNilaiSisaStokFifo !== undefined ? `FIFO: ${fmtRupiah(summary.totalNilaiSisaStokFifo)}` : undefined },
    { label: 'Total Stok Masuk', value: fmtInt(summary?.totalStokMasuk ?? 0), accent: '#0f172a' },
    { label: 'Total Nilai Stok Masuk', value: fmtRupiah(summary?.totalNilaiStokMasuk ?? 0), accent: '#047857' },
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
      if (skipped > 0) {
        pushToast('warning', `HPP diperbarui: ${updated} SKU, dilewati: ${skipped} SKU.`);
      } else {
        pushToast('success', `HPP berhasil diperbarui untuk ${updated} SKU.`);
      }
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

  function onDownloadTemplate() {
    downloadCsv('template_import_stok.csv', ['kode_barang', 'nama_barang', 'satuan', 'kategori', 'stok_awal', 'min_stok', 'hpp_satuan'], [
      ['SKU-001', 'Contoh Barang A', 'PCS', 'ATK', 10, 2, 15000],
      ['SKU-002', 'Contoh Barang B', 'BOX', 'Packaging', 0, 5, 25000],
    ]);
  }

  async function onImportFile(file: File | null) {
    setImportErr(null);
    setImportRows([]);
    setImportName(file?.name || '');
    if (!file) return;
    try {
      const text = await file.text();
      const rows = parseCsv(text);
      if (rows.length === 0) { setImportErr('File CSV kosong atau format header tidak dikenali.'); return; }
      setImportRows(rows);
    } catch {
      setImportErr('Gagal membaca file CSV.');
    }
  }

  async function submitImport() {
    if (importRows.length === 0) { setImportErr('Pilih file CSV yang valid terlebih dahulu.'); return; }
    setImportBusy(true);
    setImportErr(null);
    try {
      const payload = { rows: importRows.map((r) => ({
        kode_barang: r.kode_barang ?? r.kode ?? '',
        nama_barang: r.nama_barang ?? r.nama ?? '',
        satuan: r.satuan ?? 'PCS',
        kategori: r.kategori ?? '',
        stok_awal: r.stok_awal ?? r.awal ?? '0',
        min_stok: r.min_stok ?? r.min ?? '0',
        hpp_satuan: r.hpp_satuan ?? r.hpp ?? '',
        aktif: r.aktif ?? '',
      })) };
      const res = await fetch(`/api/warehouse/${entity.toLowerCase()}/stock/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || 'Gagal import data stok.');
      const s = json.summary || {};
      pushToast(s.failed > 0 ? 'warning' : 'success', `Import selesai: ${s.success || 0} berhasil, ${s.failed || 0} gagal.`);
      if (s.failed > 0 && Array.isArray(json.errors) && json.errors.length > 0) {
        setImportErr(`Sebagian baris gagal: ${json.errors.slice(0, 3).map((e: any) => `Baris ${e.row} (${e.kodeBarang || '-'}): ${e.error}`).join(' | ')}`);
      } else {
        setImportOpen(false);
        setImportRows([]);
        setImportName('');
      }
      onReload();
    } catch (e: any) {
      setImportErr(e?.message || 'Gagal import data stok.');
    } finally {
      setImportBusy(false);
    }
  }

  const ledgerRows = ledger?.rows ?? [];
  const ledgerPaged = paginate(ledgerRows, ledgerPage, 10);
  const skuInfo = ledger?.sku || (ledgerSku ? { kodeBarang: ledgerSku.kodeBarang, namaBarang: ledgerSku.namaBarang, kategori: ledgerSku.kategori ?? null, satuan: ledgerSku.satuan, minStok: ledgerSku.minStok, aktif: ledgerSku.aktif } : null);

  return (
    <section style={{ marginTop: 14 }}>
      <div style={{ ...kpiGrid, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 12 }}>
        {metrics.map((m) => (
          <div key={m.label} style={{ ...panel, padding: '14px 16px', minWidth: 0 }}>
            <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>{m.label}</div>
            <div style={{ marginTop: 6, fontSize: 22, fontWeight: 800, color: m.accent, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{m.value}</div>
            {m.hint ? <div style={{ marginTop: 4, fontSize: 11, color: '#64748b', fontWeight: 600 }}>{m.hint}</div> : null}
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
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#475569', paddingBottom: 10, cursor: 'pointer' }}>
              <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />
              Tampilkan nonaktif
            </label>
            {stockQ && <button type="button" style={buttonGhost} onClick={() => setStockQ('')}>Reset</button>}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10, paddingBottom: 2 }}>
            <div style={{ fontSize: 12, color: '#64748b' }}>Menampilkan <strong style={{ color: '#0f172a' }}>{filteredStock.length}</strong> SKU</div>
            <div ref={aksiRef} style={{ position: 'relative' }}>
              <button type="button" className="wms-btn" style={{ minHeight: 38, padding: '8px 12px' }} onClick={() => setAksiOpen((v) => !v)}>⋮ Aksi</button>
              {aksiOpen && (
                <div style={menuBox}>
                  <button type="button" style={menuItem} onClick={onExportCsv}>Export Data Stok (CSV)</button>
                  {manager && <button type="button" style={menuItem} onClick={() => { setAksiOpen(false); setImportOpen(true); setImportErr(null); }}>Import Data Stok (CSV)</button>}
                  {manager && <button type="button" style={menuItem} onClick={() => { setAksiOpen(false); openHppModal(); }}>Set HPP Satuan</button>}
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
                <tr><td style={td} colSpan={8}><span style={{ color: '#6b7280' }}>Tidak ada data stok.</span></td></tr>
              ) : (
                pagedStock.map((r) => (
                  <tr key={r.kodeBarang} onClick={() => void openLedger(r)} style={{ cursor: 'pointer' }} >
                    <td style={{ ...td, fontWeight: 600, color: '#0f172a' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span>{r.kodeBarang}</span>
                        {!r.aktif && <span style={{ fontSize: 10, padding: '2px 6px', borderRadius: 999, background: '#f1f5f9', color: '#64748b', border: '1px solid #e2e8f0' }}>Nonaktif</span>}
                      </div>
                    </td>
                    <td style={{ ...td, color: '#1F2937', fontWeight: 500 }}>{r.namaBarang}</td>
                    <td style={numTd}>{fmtNum(r.stokAwal)}</td>
                    <td style={{ ...numTd, color: '#047857' }}>{fmtNum(r.stokMasuk)}</td>
                    <td style={{ ...numTd, color: '#b45309' }}>{fmtNum(r.stokKeluar)}</td>
                    <td style={{ ...numTd, fontWeight: 800, color: r.sisa < 0 ? '#DC2626' : '#0f172a' }}>{fmtNum(r.sisa)}</td>
                    <td style={td}><StatusPill status={r.status} /></td>
                    <td style={{ ...td, textAlign: 'center' }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ position: 'relative', display: 'inline-block' }} ref={rowMenuKode === r.kodeBarang ? rowMenuRef : null}>
                        <button type="button" className="wms-btn" style={{ minHeight: 30, padding: '4px 8px' }} onClick={() => setRowMenuKode((k) => (k === r.kodeBarang ? null : r.kodeBarang))}>⋮</button>
                        {rowMenuKode === r.kodeBarang && (
                          <div style={{ ...menuBox, right: 0, left: 'auto', minWidth: 170 }}>
                            <button type="button" style={menuItem} onClick={() => { setRowMenuKode(null); void openLedger(r); }}>Kartu Stok</button>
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
        <p style={{ margin: '10px 0 0', fontSize: 11, color: '#94a3b8' }}>
          * Sisa = Stok Awal (s.d. sebelum periode) + Masuk - Keluar + Penyesuaian Opname (APPROVED) pada rentang tanggal. Outbound dihitung saat status PICKED/DISPATCHED/DELIVERED.
        </p>
      </div>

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
            <Info label="Sisa (periode)" value={fmtNum(Number(ledger?.sisa ?? 0))} accent={Number(ledger?.sisa ?? 0) < 0 ? '#DC2626' : '#0f172a'} />
            <Info label="Status" value={<StatusPill status={String(ledger?.status || '-')} />} />
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 10, fontSize: 12, color: '#475569' }}>
          <span>Periode: <strong style={{ color: '#0f172a' }}>{fromDate}</strong> s/d <strong style={{ color: '#0f172a' }}>{toDate}</strong></span>
          <span>Saldo Awal: <strong style={{ color: '#0f172a' }}>{fmtNum(Number(ledger?.openingBalance ?? 0))}</strong></span>
          <span>Masuk: <strong style={{ color: '#047857' }}>{fmtNum(Number(ledger?.totalMasuk ?? 0))}</strong></span>
          <span>Keluar: <strong style={{ color: '#b45309' }}>{fmtNum(Number(ledger?.totalKeluar ?? 0))}</strong></span>
          <span>Penyesuaian Opname: <strong style={{ color: '#7C3AED' }}>{fmtNum(Number(ledger?.penyesuaianOpname ?? 0))}</strong></span>
        </div>
        <div style={{ overflowX: 'auto', border: '1px solid #e5e7eb', borderRadius: 10 }}>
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
                <tr><td style={td} colSpan={6}><span style={{ color: '#6b7280' }}>Memuat kartu stok...</span></td></tr>
              ) : ledgerPaged.length === 0 ? (
                <tr><td style={td} colSpan={6}><span style={{ color: '#6b7280' }}>Tidak ada mutasi pada rentang tanggal ini.</span></td></tr>
              ) : ledgerPaged.map((r) => {
                const isAdj = r.jenis === 'PENYESUAIAN';
                const rowColor = isAdj ? '#7C3AED' : r.jenis === 'INBOUND' ? '#047857' : '#b45309';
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
                      <span style={{ marginLeft: 6, fontSize: 10, color: '#94a3b8' }}>{r.status}</span>
                    </td>
                    <td style={{ ...td, whiteSpace: 'normal', minWidth: 180 }}>{r.keterangan}</td>
                    <td style={{ ...numTd, color: rowColor, fontWeight: 700 }}>
                      {qtyLabel}
                      {r.nilaiFifo !== undefined ? <div style={{ fontSize: 10, fontWeight: 600, color: '#94a3b8' }}>FIFO: {fmtRupiah(r.nilaiFifo)}</div> : null}
                    </td>
                    <td style={{ ...numTd, fontWeight: 700, color: r.saldoBerjalan < 0 ? '#DC2626' : '#0f172a' }}>{fmtNum(r.saldoBerjalan)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <TablePagination total={ledgerRows.length} page={ledgerPage} pageSize={10} onPageChange={setLedgerPage} />

        {ledger?.fifo && (
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: '#0f172a', marginBottom: 8 }}>Valuasi &amp; Layer FIFO Tersisa</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10, marginBottom: 10 }}>
              <Info label="Total Nilai Sisa (FIFO)" value={fmtRupiah(Number(ledger.fifo.totalNilaiSisaFifo ?? 0))} />
              <Info label="Rata-rata Harga FIFO / unit" value={fmtRupiah(Number(ledger.fifo.avgCostFifo ?? 0))} />
            </div>
            {ledger.fifo.fallbackHppUsed ? (
              <div style={{ marginBottom: 8, fontSize: 11, color: '#92400e', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, padding: '6px 10px' }}>
                Sebagian layer memakai fallback HPP (lot inbound berharga 0 atau stok awal tanpa lot).
              </div>
            ) : null}
            <div style={{ overflowX: 'auto', border: '1px solid #e5e7eb', borderRadius: 10 }}>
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
                    <tr><td style={td} colSpan={6}><span style={{ color: '#6b7280' }}>Tidak ada layer tersisa.</span></td></tr>
                  ) : ledger.fifo.remainingLayers.map((l, idx) => (
                    <tr key={`${l.tanggal}-${l.noDokumen || '-'}-${idx}`}>
                      <td style={td}>{l.tanggal || '-'}</td>
                      <td style={td}>{l.noDokumen || '-'}</td>
                      <td style={numTd}>{fmtNum(l.qtySisa)}</td>
                      <td style={numTd}>{fmtRupiah(l.hargaSatuan)}</td>
                      <td style={numTd}>{fmtRupiah(l.nilai)}</td>
                      <td style={td}>
                        {l.isFallbackHpp ? (
                          <span style={{ display: 'inline-block', padding: '3px 8px', borderRadius: 999, fontSize: 10, fontWeight: 700, color: '#92400e', background: '#fef3c7', border: '1px solid #fde68a' }}>Fallback HPP</span>
                        ) : (
                          <span style={{ display: 'inline-block', padding: '3px 8px', borderRadius: 999, fontSize: 10, fontWeight: 700, color: '#047857', background: '#edf7f1', border: '1px solid #c9e8d5' }}>Lot PO/Inbound</span>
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
        <p style={{ margin: '10px 0 0', fontSize: 12, color: '#64748b' }}>Perubahan min stok memengaruhi status AMAN/MENIPIS/HABIS; HPP satuan dipakai untuk perhitungan nilai rupiah stok.</p>
      </DialogModal>

      {/* Import CSV */}
      <DialogModal
        open={importOpen}
        title="Import Data Stok (CSV)"
        description="Upload CSV untuk upsert master barang (kode_barang, nama_barang, satuan, kategori, stok_awal, min_stok, hpp_satuan)."
        confirmLabel={importBusy ? 'Mengimport...' : 'Import'}
        cancelLabel="Tutup"
        busy={importBusy}
        onClose={() => { if (!importBusy) { setImportOpen(false); setImportErr(null); } }}
        onConfirm={() => void submitImport()}
        maxWidth={720}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
          <button type="button" className="wms-btn" style={{ minHeight: 36, padding: '8px 12px' }} onClick={onDownloadTemplate}>Download Template CSV</button>
          <span style={{ fontSize: 12, color: '#64748b' }}>Kolom: kode_barang, nama_barang, satuan, kategori, stok_awal, min_stok, hpp_satuan (opsional)</span>
        </div>
        <input type="file" accept=".csv,text/csv" onChange={(e) => void onImportFile(e.target.files?.[0] || null)} style={{ fontSize: 13 }} />
        {importName && <p style={{ margin: '8px 0 0', fontSize: 12, color: '#475569' }}>File: <strong>{importName}</strong> {importRows.length > 0 ? `(${importRows.length} baris terbaca)` : ''}</p>}
        {importErr && <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 10, background: '#FEF2F2', color: '#B91C1C', border: '1px solid #FECACA', fontSize: 12 }}>{importErr}</div>}
        {importRows.length > 0 && (
          <div style={{ marginTop: 10, overflowX: 'auto', border: '1px solid #e5e7eb', borderRadius: 10 }}>
            <table style={{ ...tableStyle, minWidth: 520 }}>
              <thead><tr><th style={th}>Kode</th><th style={th}>Nama</th><th style={th}>Satuan</th><th style={{ ...th, textAlign: 'right' }}>Stok Awal</th><th style={{ ...th, textAlign: 'right' }}>Min</th><th style={{ ...th, textAlign: 'right' }}>HPP Satuan</th></tr></thead>
              <tbody>
                {importRows.slice(0, 5).map((r, idx) => (
                  <tr key={idx}>
                    <td style={td}>{r.kode_barang || r.kode || '-'}</td>
                    <td style={td}>{r.nama_barang || r.nama || '-'}</td>
                    <td style={td}>{r.satuan || 'PCS'}</td>
                    <td style={numTd}>{r.stok_awal || r.awal || '0'}</td>
                    <td style={numTd}>{r.min_stok || r.min || '0'}</td>
                    <td style={numTd}>{r.hpp_satuan || r.hpp || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {importRows.length > 5 && <div style={{ padding: '8px 10px', fontSize: 11, color: '#64748b' }}>Menampilkan 5 dari {importRows.length} baris.</div>}
          </div>
        )}
      </DialogModal>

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
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 10 }}>
          <label style={{ ...lbl, flex: 1, minWidth: 220 }}>
            <span>Cari SKU / Nama Barang</span>
            <input value={hppQ} onChange={(e) => setHppQ(e.target.value)} placeholder="Cari kode / nama..." style={inputStyle} />
          </label>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12, color: '#475569', paddingBottom: 10, cursor: 'pointer' }}>
            <input type="checkbox" checked={hppOnlyZero} onChange={(e) => setHppOnlyZero(e.target.checked)} />
            Hanya yang Rp 0
          </label>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 8, fontSize: 12 }}>
          <span style={{ color: '#64748b' }}>Menampilkan <strong style={{ color: '#0f172a' }}>{hppFiltered.length}</strong> SKU</span>
          <span style={{ color: hppChanges.length > 0 ? '#047857' : '#64748b', fontWeight: 700 }}>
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
                <tr><td style={td} colSpan={4}><span style={{ color: '#6b7280' }}>Tidak ada SKU yang cocok.</span></td></tr>
              ) : hppFiltered.map((s) => {
                const orig = Number(s.hppSatuan ?? 0);
                const draft = hppDrafts[s.kodeBarang];
                const draftVal = draft === undefined || draft.trim() === '' ? null : Number(draft);
                const invalid = draft !== undefined && (draft.trim() === '' || !Number.isFinite(draftVal) || (draftVal as number) < 0);
                const changed = !invalid && draft !== undefined && draft.trim() !== '' && Math.round(((draftVal as number) + Number.EPSILON) * 100) / 100 !== Math.round((orig + Number.EPSILON) * 100) / 100;
                return (
                  <tr key={s.kodeBarang}>
                    <td style={{ ...td, fontWeight: 600, color: '#0f172a' }}>{s.kodeBarang}</td>
                    <td style={{ ...td, color: '#1F2937' }}>{s.namaBarang}</td>
                    <td style={{ ...numTd, color: orig > 0 ? '#0f172a' : '#94a3b8' }}>{fmtRupiah(orig)}</td>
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
                          borderColor: invalid ? '#FCA5A5' : changed ? '#86EFAC' : '#D7DFE8',
                          background: invalid ? '#FEF2F2' : changed ? '#F0FDF4' : '#fff',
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
        <p style={{ margin: '10px 0 0', fontSize: 11, color: '#94a3b8' }}>
          * Hanya baris yang diubah yang dikirim. Nilai HPP harus angka &gt;= 0.
        </p>
      </DialogModal>
    </section>
  );
}

function Info({ label, value, accent }: { label: string; value: ReactNode; accent?: string }) {
  return (
    <div style={{ padding: '10px 12px', border: '1px solid #eef2f7', borderRadius: 10, background: '#fcfcfd' }}>
      <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 13, color: accent || '#0f172a', fontWeight: 700 }}>{value}</div>
    </div>
  );
}

const lbl: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600 };
const numTd: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const menuBox: React.CSSProperties = { position: 'absolute', right: 0, top: 'calc(100% + 6px)', minWidth: 200, background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, boxShadow: '0 10px 24px rgba(15,23,42,0.10)', padding: 6, zIndex: 30 };
const menuItem: React.CSSProperties = { display: 'block', width: '100%', textAlign: 'left', padding: '9px 10px', border: 'none', background: 'transparent', borderRadius: 8, fontSize: 13, color: '#334155', cursor: 'pointer' };
