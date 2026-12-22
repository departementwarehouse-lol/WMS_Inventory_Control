'use client';

import { useEffect, useRef, useState } from 'react';

const CANVAS_WIDTH = 480;
const CANVAS_HEIGHT = 140;

export default function SignaturePad({
  value,
  onChange,
  label = 'Tanda Tangan',
  hint = 'Gambar tanda tangan menggunakan mouse atau sentuhan.',
  disabled = false,
}: {
  value?: string | null;
  onChange: (dataUrl: string | null) => void;
  label?: string;
  hint?: string;
  disabled?: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastValueRef = useRef<string | null | undefined>(undefined);
  const [hasInk, setHasInk] = useState(false);

  function getCtx() {
    return canvasRef.current?.getContext('2d') ?? null;
  }

  useEffect(() => {
    if (value === lastValueRef.current) return;
    lastValueRef.current = value ?? null;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    if (!value) {
      setHasInk(false);
      return;
    }
    setHasInk(true);
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
      ctx.drawImage(img, 0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    };
    img.src = value;
  }, [value]);

  function getPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = e.currentTarget;
    const rect = canvas.getBoundingClientRect();
    const width = rect.width || CANVAS_WIDTH;
    const height = rect.height || CANVAS_HEIGHT;
    return {
      x: ((e.clientX - rect.left) / width) * CANVAS_WIDTH,
      y: ((e.clientY - rect.top) / height) * CANVAS_HEIGHT,
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled) return;
    e.preventDefault();
    const canvas = e.currentTarget;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      /* pointer capture tidak didukung */
    }
    drawingRef.current = true;
    const p = getPoint(e);
    lastPointRef.current = p;
    const ctx = getCtx();
    if (ctx) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, 1.35, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
    }
    setHasInk(true);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (disabled || !drawingRef.current) return;
    e.preventDefault();
    const ctx = getCtx();
    if (!ctx) return;
    const p = getPoint(e);
    const last = lastPointRef.current ?? p;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    lastPointRef.current = p;
  }

  function finishStroke(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    lastPointRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* pointer capture tidak didukung */
    }
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    lastValueRef.current = dataUrl;
    setHasInk(true);
    onChange(dataUrl);
  }

  function clearPad() {
    if (disabled) return;
    const ctx = getCtx();
    ctx?.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
    lastValueRef.current = null;
    setHasInk(false);
    onChange(null);
  }

  return (
    <div style={{ display: 'grid', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 700 }}>{label}</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 10, fontWeight: 700, color: hasInk ? '#059669' : 'var(--text-subtle)' }}>
            {hasInk ? 'Tanda tangan terisi' : 'Belum ditandatangani'}
          </span>
          <button
            type="button"
            className="wms-btn"
            onClick={clearPad}
            disabled={disabled || !hasInk}
            style={{ minHeight: 30, padding: '4px 10px', fontSize: 11 }}
          >
            Bersihkan
          </button>
        </div>
      </div>
      <canvas
        ref={canvasRef}
        width={CANVAS_WIDTH}
        height={CANVAS_HEIGHT}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerCancel={finishStroke}
        aria-label={label}
        style={{
          width: '100%',
          height: 'auto',
          aspectRatio: `${CANVAS_WIDTH} / ${CANVAS_HEIGHT}`,
          display: 'block',
          background: '#ffffff',
          border: '1px dashed var(--border-strong)',
          borderRadius: 10,
          touchAction: 'none',
          cursor: disabled ? 'not-allowed' : 'crosshair',
          opacity: disabled ? 0.65 : 1,
        }}
      />
      {hint ? <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{hint}</span> : null}
    </div>
  );
}
