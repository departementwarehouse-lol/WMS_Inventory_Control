'use client';

import { useEffect, useMemo, useState } from 'react';
import DialogModal from '@/components/ui/DialogModal';
import { downloadCsv, parseTabularFile, type TabularRow } from '@/lib/import-export';
import { extractHppImportFields, parseHppImportValue } from '@/lib/hpp-import';
import type { StockItem, WarehouseEntity } from './types';
import { buttonGhost, tableStyle, td, th } from './shared';

type ToastTone = 'success' | 'error' | 'info' | 'warning';

type ImportResult = {
  updated: number;
  skipped: number;
  failed: number;
  total: number;
  errors: string[];
};

export default function HppImportModal({
  open,
  entity,
  stock,
  onClose,
  onImported,
  pushToast,
}: {
  open: boolean;
  entity: WarehouseEntity;
  stock: StockItem[];
  onClose: () => void;
  onImported: () => Promise<void> | void;
  pushToast: (tone: ToastTone, message: string) => void;
}) {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<TabularRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);

  useEffect(() => {
    if (!open) return;
    setFileName('');
    setRows([]);
    setParseError(null);
    setBusy(false);
    setResult(null);
    setFileInputKey((k) => k + 1);
  }, [open]);

  const preview = useMemo(() => {
    let valid = 0;
    let invalid = 0;
    for (const row of rows) {
      const { kodeBarang, hppRaw } = extractHppImportFields(row);
      const hpp = parseHppImportValue(hppRaw);
      if (kodeBarang && hpp !== null) valid += 1;
      else invalid += 1;
    }
    const previewRows = rows.slice(0, 5).map((row) => {
      const { kodeBarang, namaBarang, hppRaw } = extractHppImportFields(row);
      const hpp = parseHppImportValue(hppRaw);
      return {
        kodeBarang: kodeBarang || '-',
        namaBarang: namaBarang || '-',
        hpp: hpp === null ? `Tidak valid (${String(hppRaw ?? '').trim() || '-'})` : String(hpp),
        ok: Boolean(kodeBarang) && hpp !== null,
      };
    });
    return { valid, invalid, previewRows };
  }, [rows]);

  async function handleFile(file: File | null) {
    setParseError(null);
    setResult(null);
    setRows([]);
    setFileName(file?.name || '');
    if (!file) return;
    try {
      const parsed = await parseTabularFile(file);
      if (parsed.length === 0) {
        setParseError('File kosong atau format header tidak dikenali.');
        return;
      }
      setRows(parsed);
    } catch (e: any) {
      setParseError(e?.message || 'Gagal membaca file.');
    }
  }

  function downloadTemplate() {
    const headers = ['kode_barang', 'nama_barang', 'hpp_satuan'];
    const templateRows: Array<Array<string | number>> = stock.length > 0
      ? stock.map((s) => {
          const hpp = Number(s.hppSatuan ?? 0);
          return [s.kodeBarang, s.namaBarang || '', Number.isFinite(hpp) ? hpp : 0];
        })
      : [['SKU-001', 'Contoh Barang', 0]];
    downloadCsv(`template_import_hpp_${entity.toLowerCase()}.csv`, headers, templateRows);
  }

  async function submit() {
    if (busy || rows.length === 0) return;
    setBusy(true);
    setParseError(null);
    try {
      const res = await fetch(`/api/warehouse/${entity.toLowerCase()}/master-barang/import-hpp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rows }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) throw new Error(json.error || `Gagal import HPP (${res.status}).`);

      const nextResult: ImportResult = {
        updated: Number(json.updated ?? 0),
        skipped: Number(json.skipped ?? 0),
        failed: Number(json.failed ?? 0),
        total: Number(json.total ?? rows.length),
        errors: Array.isArray(json.errors)
          ? json.errors.map((e: any) => {
              const row = e?.row !== undefined ? `Baris ${e.row}` : 'Baris';
              const kode = e?.kodeBarang ? ` (${e.kodeBarang})` : '';
              return `${row}${kode}: ${e?.error || 'Gagal'}`;
            })
          : [],
      };
      setResult(nextResult);

      const summary = `Import HPP: ${nextResult.updated} berhasil, ${nextResult.skipped} dilewati, ${nextResult.failed} gagal.`;
      if (nextResult.failed > 0 || nextResult.skipped > 0) pushToast('warning', summary);
      else pushToast('success', summary);

      if (nextResult.updated > 0) {
        await onImported();
      }
    } catch (e: any) {
      setParseError(e?.message || 'Gagal import HPP.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <DialogModal
      open={open}
      title="Import HPP"
      description="Update massal hpp_satuan master barang dari file CSV/XLSX (khusus SPV/SUPERVISOR/HOD)."
      confirmLabel={busy ? 'Menyimpan...' : 'Simpan / Import HPP'}
      cancelLabel="Tutup"
      onClose={() => { if (!busy) onClose(); }}
      onConfirm={() => void submit()}
      busy={busy}
      confirmDisabled={busy || rows.length === 0 || preview.valid === 0}
      maxWidth={860}
    >
      <div style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <button type="button" style={buttonGhost} onClick={downloadTemplate} disabled={busy}>
            Download Template CSV
          </button>
          <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
            Kolom: <b>kode_barang</b>, <b>nama_barang</b>, <b>hpp_satuan</b>
          </span>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
          Upload File (.csv / .xlsx, maks. 5 MB)
          <input
            key={fileInputKey}
            type="file"
            accept=".csv,.xlsx"
            onChange={(e) => void handleFile(e.target.files?.[0] ?? null)}
            style={{ fontSize: 13 }}
          />
        </label>

        {fileName ? (
          <div style={{ fontSize: 12, color: '#475569' }}>
            File: <b>{fileName}</b> · <b>{rows.length}</b> baris terdeteksi ·{' '}
            <b style={{ color: preview.valid > 0 ? '#047857' : 'var(--danger)' }}>{preview.valid}</b> siap diimpor
            {preview.invalid > 0 ? <> · <b style={{ color: '#b45309' }}>{preview.invalid}</b> tidak valid</> : null}
          </div>
        ) : null}

        {parseError ? (
          <div style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid #fecaca', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 12, fontWeight: 600 }}>
            {parseError}
          </div>
        ) : null}

        {preview.previewRows.length > 0 ? (
          <div>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-subtle)', marginBottom: 4 }}>
              Preview 5 baris pertama
            </div>
            <div className="wms-table-wrap" style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 10 }}>
              <table style={tableStyle}>
                <thead>
                  <tr>
                    <th style={th}>kode_barang</th>
                    <th style={th}>nama_barang</th>
                    <th style={{ ...th, textAlign: 'right' }}>hpp_satuan</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.previewRows.map((r, idx) => (
                    <tr key={idx}>
                      <td style={td}>{r.kodeBarang}</td>
                      <td style={td}>{r.namaBarang}</td>
                      <td style={{ ...td, textAlign: 'right', color: r.ok ? '#047857' : 'var(--danger)', fontWeight: 700 }}>{r.hpp}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {rows.length > 5 ? (
              <div style={{ marginTop: 4, fontSize: 11, color: 'var(--text-subtle)' }}>
                Menampilkan 5 baris contoh dari {rows.length} baris.
              </div>
            ) : null}
          </div>
        ) : null}

        {result ? (
          <div style={{ display: 'grid', gap: 6, padding: '10px 12px', borderRadius: 10, border: '1px solid var(--border-subtle)', background: 'var(--surface-muted)' }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: result.failed > 0 || result.skipped > 0 ? '#b45309' : '#047857' }}>
              Hasil import: {result.updated} berhasil · {result.skipped} dilewati · {result.failed} gagal · total {result.total} baris
            </div>
            {result.errors.length > 0 ? (
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 11, color: 'var(--danger)', maxHeight: 160, overflow: 'auto' }}>
                {result.errors.slice(0, 50).map((err, idx) => <li key={idx}>{err}</li>)}
              </ul>
            ) : null}
            {result.errors.length > 50 ? (
              <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
                Menampilkan 50 dari {result.errors.length} error.
              </div>
            ) : null}
          </div>
        ) : null}

        <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
          Hanya memperbarui <b>hpp_satuan</b> pada SKU yang sudah ada di master barang. SKU tidak dikenal akan dilewati (tidak membuat produk baru).
          Nilai HPP boleh memakai format ribuan (mis. Rp 1.500,50).
        </div>
      </div>
    </DialogModal>
  );
}
