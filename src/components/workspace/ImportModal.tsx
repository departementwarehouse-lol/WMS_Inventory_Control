'use client';

import { useEffect, useState } from 'react';
import DialogModal from '@/components/ui/DialogModal';
import { downloadCsv, downloadXlsx, parseTabularFile, type TabularRow } from '@/lib/import-export';
import { buttonGhost, tableStyle, td, th } from './shared';

export type ImportResult = { success: number; failed: number; errors?: string[]; warnings?: string[] };

export default function ImportModal({
  open,
  title,
  description,
  templateName,
  templateHeaders,
  templateRows,
  onClose,
  onImport,
  busy = false,
}: {
  open: boolean;
  title: string;
  description?: string;
  templateName: string;
  templateHeaders: string[];
  templateRows?: Array<Array<string | number>>;
  onClose: () => void;
  onImport: (rows: TabularRow[]) => Promise<ImportResult>;
  busy?: boolean;
}) {
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<TabularRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setFileName('');
    setRows([]);
    setParseError(null);
    setResult(null);
    setImporting(false);
  }, [open]);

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
    } catch (e) {
      setParseError(e instanceof Error ? e.message : 'Gagal membaca file.');
    }
  }

  async function submit() {
    if (rows.length === 0 || importing) return;
    setImporting(true);
    setParseError(null);
    try {
      const res = await onImport(rows);
      setResult(res);
      const hasWarnings = Array.isArray(res.warnings) && res.warnings.length > 0;
      if (res.failed === 0 && !hasWarnings) onClose();
    } catch (e) {
      setParseError(e instanceof Error ? e.message : 'Gagal memproses import.');
    } finally {
      setImporting(false);
    }
  }

  const previewRows = rows.slice(0, 5);
  const previewHeaders = previewRows[0] ? Object.keys(previewRows[0]) : [];

  return (
    <DialogModal
      open={open}
      title={title}
      description={description}
      onClose={() => { if (!importing && !busy) onClose(); }}
      cancelLabel="Tutup"
      confirmLabel={importing ? 'Mengimport...' : 'Import Sekarang'}
      onConfirm={() => void submit()}
      busy={importing || busy}
      confirmDisabled={rows.length === 0}
      maxWidth={860}
    >
      <div style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" style={buttonGhost} onClick={() => downloadXlsx(`${templateName}.xlsx`, 'Template', templateHeaders, templateRows ?? [])}>Download Template (.xlsx)</button>
          <button type="button" style={buttonGhost} onClick={() => downloadCsv(`${templateName}.csv`, templateHeaders, templateRows ?? [])}>Download Template (.csv)</button>
        </div>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
          Upload File (.csv / .xlsx, maks. 5 MB)
          <input type="file" accept=".csv,.xlsx,.xls" onChange={(e) => void handleFile(e.target.files?.[0] ?? null)} style={{ fontSize: 13 }} />
        </label>

        {fileName ? <div style={{ fontSize: 12, color: '#475569' }}>File: <b>{fileName}</b> · <b>{rows.length}</b> baris terdeteksi</div> : null}

        {parseError ? (
          <div style={{ padding: '8px 12px', borderRadius: 10, border: '1px solid #fecaca', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 12, fontWeight: 600 }}>{parseError}</div>
        ) : null}

        {previewRows.length > 0 && (
          <div className="wms-table-wrap" style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 10 }}>
            <table style={tableStyle}>
              <thead>
                <tr>{previewHeaders.map((h) => <th key={h} style={th}>{h}</th>)}</tr>
              </thead>
              <tbody>
                {previewRows.map((r, idx) => (
                  <tr key={idx}>{previewHeaders.map((h) => <td key={h} style={td}>{r[h] || '-'}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {rows.length > 5 ? <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>Menampilkan 5 baris contoh dari {rows.length} baris.</div> : null}

        {result ? (
          <div style={{ display: 'grid', gap: 6 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: result.failed === 0 && !(result.warnings && result.warnings.length > 0) ? '#047857' : '#b45309' }}>
              Hasil: {result.success} berhasil · {result.failed} gagal
            </div>
            {result.errors && result.errors.length > 0 ? (
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 11, color: 'var(--danger)', maxHeight: 140, overflow: 'auto' }}>
                {result.errors.slice(0, 20).map((err, idx) => <li key={idx}>{err}</li>)}
              </ul>
            ) : null}
            {result.warnings && result.warnings.length > 0 ? (
              <div style={{ display: 'grid', gap: 4 }}>
                <div style={{ fontSize: 11, fontWeight: 700, color: '#b45309' }}>Peringatan ({result.warnings.length})</div>
                <ul style={{ margin: 0, paddingLeft: 18, fontSize: 11, color: '#b45309', maxHeight: 120, overflow: 'auto' }}>
                  {result.warnings.slice(0, 20).map((warn, idx) => <li key={idx}>{warn}</li>)}
                </ul>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </DialogModal>
  );
}
