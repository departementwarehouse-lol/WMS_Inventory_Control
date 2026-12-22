'use client';

import { useEffect, useId, useRef } from 'react';

export default function DialogModal({
  open,
  title,
  description,
  children,
  confirmLabel = 'Simpan',
  cancelLabel = 'Batal',
  onConfirm,
  onClose,
  busy = false,
  confirmDisabled = false,
  danger = false,
  maxWidth,
}: {
  open: boolean;
  title: string;
  description?: string;
  children?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm?: () => void;
  onClose: () => void;
  busy?: boolean;
  confirmDisabled?: boolean;
  danger?: boolean;
  maxWidth?: number;
}) {
  const titleId = useId();
  const cardRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, busy]);

  useEffect(() => {
    if (open) {
      // focus first focusable element for basic accessibility
      const t = setTimeout(() => {
        const el = cardRef.current?.querySelector<HTMLElement>('input, select, textarea, button:not([data-modal-close])');
        el?.focus();
      }, 0);
      return () => clearTimeout(t);
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="wms-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div className="wms-modal-card" ref={cardRef} style={maxWidth ? { maxWidth } : undefined}>
        <div className="wms-modal-header">
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'flex-start' }}>
            <div style={{ minWidth: 0 }}>
              <h2 id={titleId} className="wms-modal-title">{title}</h2>
              {description ? <p className="wms-modal-desc">{description}</p> : null}
            </div>
            <button
              type="button"
              data-modal-close
              onClick={onClose}
              disabled={busy}
              aria-label="Tutup"
              style={{ border: '1px solid var(--border-subtle)', background: 'var(--surface)', color: 'var(--text-muted)', borderRadius: 8, width: 36, height: 36, fontSize: 18, lineHeight: 1, flexShrink: 0 }}
            >
              ×
            </button>
          </div>
        </div>

        <div className="wms-modal-body">
          {children ? children : <div style={{ minHeight: 8 }} />}
        </div>

        <div className="wms-modal-actions">
          <button type="button" className="wms-btn" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </button>
          {onConfirm && (
            <button
              type="button"
              className={`wms-btn ${danger ? 'wms-btn-danger' : 'wms-btn-primary'}`}
              onClick={onConfirm}
              disabled={busy || confirmDisabled}
            >
              {busy ? 'Memproses...' : confirmLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
