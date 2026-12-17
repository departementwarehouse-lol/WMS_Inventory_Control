'use client';

export default function PrintToolbar({
  title,
  mode,
}: {
  title: string;
  mode: 'lengkap' | 'tanpa-harga';
}) {
  return (
    <div className="print-toolbar" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', padding: '12px 16px', borderBottom: '1px solid #e5e7eb', background: '#fff', position: 'sticky', top: 0, zIndex: 20 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 700, color: '#111827' }}>{title}</div>
        <div style={{ fontSize: 12, color: '#6b7280', marginTop: 2 }}>Mode: {mode === 'lengkap' ? 'PDF Lengkap (dengan harga)' : 'PDF Tanpa Harga'}</div>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={() => window.print()} style={{ padding: '10px 14px', borderRadius: 10, border: '1px solid #1d4ed8', background: '#1d4ed8', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
          Cetak / Simpan PDF
        </button>
        <button type="button" onClick={() => window.close()} style={{ padding: '10px 14px', borderRadius: 10, border: '1px solid #d1d5db', background: '#fff', color: '#374151', fontWeight: 600, cursor: 'pointer' }}>
          Tutup
        </button>
      </div>
      <style>{`
        @media print {
          .print-toolbar { display: none !important; }
          body { background: #fff !important; }
          .print-page { box-shadow: none !important; margin: 0 !important; padding: 0 !important; max-width: none !important; }
          @page { size: A4 portrait; margin: 14mm 14mm 16mm 14mm; }
        }
      `}</style>
    </div>
  );
}
