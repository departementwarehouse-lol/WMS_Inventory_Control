'use client';

import { useState } from 'react';

type Props = {
  entity: string;
  report: string;
  filters?: Record<string, unknown>;
  label?: string;
  disabled?: boolean;
  className?: string;
  style?: React.CSSProperties;
  onToast?: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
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
}: Props) {
  const [busy, setBusy] = useState(false);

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
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
      const msg = json?.truncated
        ? `Berhasil disimpan ke Google Drive Anda (${Number(json.rowCount || 0).toLocaleString('id-ID')} baris, terpotong ke batas maksimum).`
        : 'Berhasil disimpan ke Google Drive Anda.';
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

  return (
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
  );
}
