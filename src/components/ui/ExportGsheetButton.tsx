'use client';

import { useState } from 'react';
import { shareOrOpenWa } from '@/lib/whatsapp-share';

export type ExportGsheetResult = {
  url: string;
  title?: string;
  publicShared?: boolean;
};

type Props = {
  entity: string;
  report: string;
  filters?: Record<string, unknown>;
  label?: string;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  onToast?: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  onExported?: (result: ExportGsheetResult) => void;
};

type ExportResult = {
  url: string;
  title: string;
  publicShared: boolean;
  warning?: string;
  rowCount: number;
  truncated: boolean;
};

async function copyText(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to legacy copy
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

const panelStyle: React.CSSProperties = {
  position: 'fixed',
  right: 16,
  bottom: 16,
  zIndex: 1200,
  width: 'min(430px, calc(100vw - 32px))',
  background: '#ffffff',
  color: '#0f172a',
  border: '1px solid #cbd5e1',
  borderRadius: 12,
  boxShadow: '0 16px 40px rgba(15, 23, 42, 0.22)',
  padding: 14,
  display: 'grid',
  gap: 10,
  fontSize: 12,
};

const actionButtonStyle: React.CSSProperties = {
  minHeight: 32,
  padding: '6px 10px',
  borderRadius: 8,
  border: '1px solid #cbd5e1',
  background: '#f8fafc',
  color: '#0f172a',
  fontWeight: 700,
  cursor: 'pointer',
  fontSize: 12,
  textDecoration: 'none',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
};

export default function ExportGsheetButton({
  entity,
  report,
  filters,
  label = 'Export Google Sheets',
  disabled,
  className,
  style,
  onToast,
  onExported,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [copied, setCopied] = useState(false);

  function notify(tone: 'success' | 'error' | 'info' | 'warning', message: string) {
    if (onToast) onToast(tone, message);
    else if (tone === 'error' || tone === 'warning') window.alert(message);
  }

  async function handleClick() {
    if (busy || disabled) return;
    setBusy(true);
    try {
      const res = await fetch('/api/google/export-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entity, report, filters: filters || {} }),
      });
      const json = await res.json().catch(() => ({} as any));

      if (res.status === 401 && json?.code === 'GOOGLE_NOT_CONNECTED') {
        const returnTo = `${window.location.pathname}${window.location.search}`;
        window.location.href = `/api/google/auth?returnTo=${encodeURIComponent(returnTo)}`;
        return;
      }

      if (!res.ok || !json?.ok) {
        const msg = json?.error || 'Gagal export ke Google Sheets.';
        if (onToast) onToast('error', msg);
        else window.alert(msg);
        return;
      }

      const url = String(json.url || '');
      if (!url) {
        const msg = 'Link Google Sheets tidak ditemukan pada respons server.';
        if (onToast) onToast('error', msg);
        else window.alert(msg);
        return;
      }

      const title = String(json.title || '');
      const publicShared = json.publicShared === true;
      const warning = typeof json.warning === 'string' && json.warning.trim() ? json.warning.trim() : undefined;
      const rowCount = Number(json.rowCount || 0);
      const truncated = Boolean(json.truncated);

      setResult({ url, title, publicShared, warning, rowCount, truncated });
      setCopied(false);
      onExported?.({ url, title: title || undefined, publicShared });

      const baseMsg = truncated
        ? `Berhasil disimpan ke Google Drive Anda (${rowCount.toLocaleString('id-ID')} baris, terpotong ke batas maksimum).`
        : 'Berhasil disimpan ke Google Drive Anda.';
      const msg = publicShared ? baseMsg : `${baseMsg} Izin publik belum aktif; cek peringatan pada panel hasil.`;
      if (onToast) onToast('success', msg);
      else window.alert(msg);
    } catch (e: any) {
      const msg = e?.message || 'Gagal export ke Google Sheets.';
      if (onToast) onToast('error', msg);
      else window.alert(msg);
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy() {
    if (!result) return;
    const ok = await copyText(result.url);
    setCopied(ok);
    if (ok) {
      notify('success', 'Link Google Sheets disalin ke clipboard.');
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      notify('error', 'Gagal menyalin link. Salin link secara manual dari panel.');
    }
  }

  async function handleShare() {
    if (!result) return;
    const title = result.title || 'Laporan WMS';
    const outcome = await shareOrOpenWa({
      title,
      text: `${title} — Google Sheets`,
      url: result.url,
    });
    if (outcome === 'copied') {
      notify('info', 'Teks terlalu panjang; pesan disalin ke clipboard. Tempel di WhatsApp.');
    } else if (outcome === 'blocked') {
      notify('error', 'Tidak dapat membuka WhatsApp otomatis. Salin link secara manual.');
    }
  }

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => void handleClick()}
        disabled={disabled || busy}
        style={style}
        title="Simpan laporan ini sebagai Google Sheets di Google Drive Anda"
      >
        {busy ? 'Mengekspor…' : label}
      </button>

      {result && (
        <div role="dialog" aria-label="Hasil export Google Sheets" style={panelStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
            <div style={{ fontWeight: 800, fontSize: 13 }}>Google Sheets berhasil dibuat</div>
            <button
              type="button"
              aria-label="Tutup panel"
              onClick={() => setResult(null)}
              style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 18, lineHeight: 1, color: '#64748b', padding: 2 }}
            >
              ×
            </button>
          </div>

          {result.title ? (
            <div style={{ fontSize: 11, color: '#475569' }}>
              {result.title}
              {result.truncated ? ' · terpotong ke batas maksimum baris' : ''}
            </div>
          ) : null}

          <a href={result.url} target="_blank" rel="noopener noreferrer" style={{ color: '#1d4ed8', wordBreak: 'break-all', fontSize: 12 }}>
            {result.url}
          </a>

          {result.publicShared === false && (
            <div style={{ background: '#fffbeb', border: '1px solid #fcd34d', color: '#92400e', borderRadius: 8, padding: '8px 10px', fontSize: 11, lineHeight: 1.45 }}>
              Pastikan izin akses link diubah ke &ldquo;Siapa saja yang memiliki link&rdquo; sebelum dibagikan.
              {result.warning ? <div style={{ marginTop: 4 }}>{result.warning}</div> : null}
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a href={result.url} target="_blank" rel="noopener noreferrer" style={actionButtonStyle}>
              Buka Sheet
            </a>
            <button type="button" style={actionButtonStyle} onClick={() => void handleCopy()}>
              {copied ? 'Tersalin' : 'Salin Link'}
            </button>
            <button
              type="button"
              style={{ ...actionButtonStyle, borderColor: '#16a34a', color: '#15803d', background: '#f0fdf4' }}
              onClick={() => void handleShare()}
            >
              Bagikan ke WA
            </button>
          </div>
        </div>
      )}
    </>
  );
}
