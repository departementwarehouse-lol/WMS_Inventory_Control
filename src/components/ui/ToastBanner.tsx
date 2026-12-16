'use client';

import { useEffect } from 'react';

export type ToastTone = 'success' | 'error' | 'info' | 'warning';

export type ToastItem = {
  id: string;
  tone: ToastTone;
  message: string;
};

export function ToastBanner({
  tone,
  message,
  onClose,
  autoHideMs = 3200,
}: {
  tone: ToastTone;
  message: string;
  onClose?: () => void;
  autoHideMs?: number;
}) {
  useEffect(() => {
    if (!onClose || autoHideMs <= 0) return;
    const t = setTimeout(onClose, autoHideMs);
    return () => clearTimeout(t);
  }, [onClose, autoHideMs, message, tone]);

  if (!message) return null;

  return (
    <div className={`wms-toast wms-toast-${tone}`} role={tone === 'error' ? 'alert' : 'status'} aria-live="polite">
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <span>{message}</span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup notifikasi"
            style={{ border: 'none', background: 'transparent', color: 'inherit', fontSize: 16, lineHeight: 1, padding: 0, marginLeft: 8 }}
          >
            ×
          </button>
        )}
      </div>
    </div>
  );
}

export function ToastStack({
  items,
  onClose,
}: {
  items: ToastItem[];
  onClose: (id: string) => void;
}) {
  if (items.length === 0) return null;
  return (
    <div className="wms-toast-stack" aria-live="polite" aria-atomic="false">
      {items.map((item) => (
        <ToastBanner
          key={item.id}
          tone={item.tone}
          message={item.message}
          onClose={() => onClose(item.id)}
        />
      ))}
    </div>
  );
}
