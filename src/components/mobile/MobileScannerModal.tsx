'use client';

import { useEffect, useRef, useState } from 'react';
import type { Html5Qrcode } from 'html5-qrcode';

const SCANNER_REGION_ID = 'wms-mobile-scanner-region';

export default function MobileScannerModal({
  open,
  onClose,
  onResult,
}: {
  open: boolean;
  onClose: () => void;
  onResult: (text: string) => void;
}) {
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let handled = false;
    setError(null);
    setStarting(true);

    const stop = async () => {
      const scanner = scannerRef.current;
      scannerRef.current = null;
      if (!scanner) return;
      try { await scanner.stop(); } catch { /* sudah berhenti */ }
      try { scanner.clear(); } catch { /* region sudah kosong */ }
    };

    (async () => {
      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
        if (cancelled) return;
        const scanner = new Html5Qrcode(SCANNER_REGION_ID, {
          verbose: false,
          formatsToSupport: [
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.QR_CODE,
          ],
        });
        scannerRef.current = scanner;
        await scanner.start(
          { facingMode: 'environment' },
          { fps: 10 },
          (decodedText) => {
            if (handled) return;
            handled = true;
            onResultRef.current(decodedText);
            void stop();
          },
          () => { /* frame tanpa barcode diabaikan */ }
        );
        if (cancelled) await stop();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Kamera tidak dapat digunakan.');
      } finally {
        if (!cancelled) setStarting(false);
      }
    })();

    return () => {
      cancelled = true;
      void stop();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 130, background: 'rgba(2, 6, 23, 0.94)', color: '#FFFFFF', display: 'flex', flexDirection: 'column', padding: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
        <div style={{ fontSize: 15, fontWeight: 800 }}>Scan Barcode / QR</div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup scanner"
          style={{ width: 38, height: 38, borderRadius: 999, border: '1px solid rgba(255,255,255,0.25)', background: 'rgba(255,255,255,0.08)', color: '#FFFFFF', fontSize: 18, lineHeight: 1, cursor: 'pointer' }}
        >
          ✕
        </button>
      </div>

      <div id={SCANNER_REGION_ID} style={{ width: '100%', borderRadius: 14, overflow: 'hidden', background: '#000000', minHeight: 240, flex: '0 0 auto' }} />

      <div style={{ marginTop: 12, display: 'grid', gap: 8 }}>
        {starting ? <div style={{ fontSize: 12.5, color: '#CBD5E1' }}>Menyalakan kamera belakang…</div> : null}
        {error ? (
          <div style={{ padding: '10px 12px', borderRadius: 10, background: 'rgba(220, 38, 38, 0.18)', border: '1px solid rgba(248, 113, 113, 0.45)', color: '#FECACA', fontSize: 12.5, lineHeight: 1.55 }}>
            Kamera tidak tersedia: {error} Gunakan input manual SKU di form.
          </div>
        ) : (
          <div style={{ fontSize: 12, color: '#94A3B8', lineHeight: 1.55 }}>
            Arahkan kamera ke barcode SKU (Code-128 / EAN-13 / Code-39) atau QR Code. Kamera belakang dipakai otomatis.
          </div>
        )}
      </div>
    </div>
  );
}
