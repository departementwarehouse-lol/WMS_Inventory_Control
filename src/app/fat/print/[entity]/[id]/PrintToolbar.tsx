'use client';

export default function PrintToolbar({ title }: { title: string }) {
  return (
    <div className="no-print" style={{ width: '210mm', maxWidth: '100%', margin: '0 auto 12px', display: 'flex', justifyContent: 'space-between', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: '#334155' }}>{title}</div>
      <button
        type="button"
        onClick={() => window.print()}
        style={{ padding: '10px 14px', borderRadius: 10, border: '1px solid #1d4ed8', background: '#1d4ed8', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
      >
        Cetak / Simpan PDF
      </button>
    </div>
  );
}
