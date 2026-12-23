'use client';

import { useEffect, useRef, useState } from 'react';
import type { Html5Qrcode } from 'html5-qrcode';

const SCANNER_REGION_ID = 'wms-mobile-scanner-region';

type CameraDeviceLike = { id: string; label: string };
type CameraTarget = string | MediaTrackConstraints;

function buildCameraAttempts(cameras: CameraDeviceLike[]): CameraTarget[] {
  const attempts: CameraTarget[] = [];
  const push = (target: CameraTarget) => {
    const exists = attempts.some((item) =>
      typeof item === 'string' && typeof target === 'string'
        ? item === target
        : typeof item !== 'string' && typeof target !== 'string'
    );
    if (!exists) attempts.push(target);
  };

  const backCamera = cameras.find((c) => /back|rear|environment/i.test(c.label || ''));
  if (cameras.length > 1 && backCamera) push(backCamera.id);
  push({ facingMode: 'environment' });
  if (cameras.length > 0) push(cameras[0].id);
  return attempts;
}

function toErrorMessage(err: unknown): string {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : err && typeof err === 'object' && 'message' in err
          ? String((err as { message?: unknown }).message || '')
          : '';
  const text = message.trim() || 'Kamera tidak dapat digunakan.';
  return text.length > 180 ? `${text.slice(0, 177)}…` : text;
}

export default function MobileScannerModal({
  open,
  onClose,
  onResult,
}: {
  open: boolean;
  onClose: () => void;
  onResult: (text: string) => void;
}) {
  const regionRef = useRef<HTMLDivElement | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualValue, setManualValue] = useState('');

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    let handled = false;
    let delayTimer: ReturnType<typeof setTimeout> | null = null;
    setError(null);
    setStarting(true);

    const stopScanner = async (scanner: Html5Qrcode | null) => {
      if (!scanner) return;
      try {
        await scanner.stop();
      } catch {
        /* kamera sudah berhenti / belum sempat menyala */
      }
      try {
        scanner.clear();
      } catch {
        /* region sudah kosong */
      }
      if (scannerRef.current === scanner) scannerRef.current = null;
    };

    (async () => {
      try {
        const { Html5Qrcode, Html5QrcodeSupportedFormats } = await import('html5-qrcode');
        if (cancelled) return;

        // Container harus benar-benar ada di DOM sebelum kamera dinyalakan.
        if (!regionRef.current || !document.getElementById(SCANNER_REGION_ID)) {
          throw new Error('Area kamera belum siap di layar.');
        }

        // Beri jeda singkat agar container selesai di-layout (penting di Android & iPhone).
        await new Promise<void>((resolve) => {
          delayTimer = setTimeout(resolve, 150);
        });
        if (cancelled) return;

        const scanner = new Html5Qrcode(SCANNER_REGION_ID, {
          verbose: false,
          formatsToSupport: [
            Html5QrcodeSupportedFormats.QR_CODE,
            Html5QrcodeSupportedFormats.CODE_128,
            Html5QrcodeSupportedFormats.EAN_13,
            Html5QrcodeSupportedFormats.CODE_39,
            Html5QrcodeSupportedFormats.UPC_A,
          ],
        });
        scannerRef.current = scanner;

        const scanConfig = {
          fps: 10,
          // Kotak horizontal lebih pas untuk barcode 1D (Code-128 / EAN-13) di kardus.
          qrbox: { width: 250, height: 150 },
        };
        const onScanSuccess = (decodedText: string) => {
          if (handled) return;
          handled = true;
          onResultRef.current(decodedText);
          void stopScanner(scanner);
        };
        const onScanFailure = () => {
          /* frame tanpa barcode diabaikan */
        };

        let cameras: CameraDeviceLike[] = [];
        try {
          cameras = await Html5Qrcode.getCameras();
        } catch {
          cameras = [];
        }
        if (cancelled) return;

        const attempts = buildCameraAttempts(cameras);
        let lastError: unknown = null;
        for (const target of attempts) {
          if (cancelled) return;
          try {
            await scanner.start(target, scanConfig, onScanSuccess, onScanFailure);
            lastError = null;
            break;
          } catch (err) {
            lastError = err;
            try {
              await scanner.stop();
            } catch {
              /* belum menyala */
            }
            try {
              scanner.clear();
            } catch {
              /* region kosong */
            }
          }
        }
        if (lastError) throw lastError;
        if (cancelled) await stopScanner(scanner);
      } catch (e) {
        if (!cancelled) setError(toErrorMessage(e));
      } finally {
        if (!cancelled) setStarting(false);
      }
    })();

    return () => {
      cancelled = true;
      if (delayTimer) clearTimeout(delayTimer);
      void stopScanner(scannerRef.current);
    };
  }, [open, retryKey]);

  if (!open) return null;

  function submitManual() {
    const value = manualValue.trim();
    if (!value) return;
    onResult(value);
  }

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

      <div
        id={SCANNER_REGION_ID}
        ref={regionRef}
        style={{ width: '100%', borderRadius: 14, overflow: 'hidden', background: '#000000', minHeight: 240, flex: '0 0 auto' }}
      />

      <div style={{ marginTop: 12, display: 'grid', gap: 8 }}>
        {starting ? <div style={{ fontSize: 12.5, color: '#CBD5E1' }}>Menyalakan kamera…</div> : null}

        {error ? (
          <div style={{ padding: '10px 12px', borderRadius: 10, background: 'rgba(220, 38, 38, 0.18)', border: '1px solid rgba(248, 113, 113, 0.45)', color: '#FECACA', fontSize: 12.5, lineHeight: 1.55 }}>
            <div style={{ fontWeight: 700, marginBottom: 2 }}>Kamera tidak tersedia</div>
            <div style={{ wordBreak: 'break-word' }}>{error}</div>
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setRetryKey((k) => k + 1)}
                style={{ minHeight: 38, padding: '7px 12px', borderRadius: 9, border: 'none', background: 'var(--brand-primary)', color: '#FFFFFF', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}
              >
                Coba Lagi
              </button>
              <button
                type="button"
                onClick={() => setManualOpen((v) => !v)}
                style={{ minHeight: 38, padding: '7px 12px', borderRadius: 9, border: '1px solid rgba(255,255,255,0.35)', background: 'rgba(255,255,255,0.08)', color: '#FFFFFF', fontSize: 12.5, fontWeight: 800, cursor: 'pointer' }}
              >
                Input Manual
              </button>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 12, color: '#94A3B8', lineHeight: 1.55 }}>
            Arahkan kamera ke barcode SKU (Code-128 / EAN-13 / Code-39 / UPC-A) atau QR Code. Kamera belakang dipakai otomatis.
          </div>
        )}

        {manualOpen ? (
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              value={manualValue}
              onChange={(e) => setManualValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  submitManual();
                }
              }}
              placeholder="Ketik / tempel SKU"
              autoFocus
              style={{ flex: 1, minHeight: 44, padding: '9px 12px', borderRadius: 10, border: '1px solid rgba(255,255,255,0.3)', background: 'rgba(255,255,255,0.08)', color: '#FFFFFF', fontSize: 16, outline: 'none', boxSizing: 'border-box' }}
            />
            <button
              type="button"
              onClick={submitManual}
              disabled={!manualValue.trim()}
              style={{ minHeight: 44, padding: '9px 14px', borderRadius: 10, border: 'none', background: 'var(--brand-primary)', color: '#FFFFFF', fontSize: 13, fontWeight: 800, cursor: manualValue.trim() ? 'pointer' : 'not-allowed', opacity: manualValue.trim() ? 1 : 0.6 }}
            >
              Pakai
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
