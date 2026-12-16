'use client';

export function paginate<T>(rows: T[], page: number, pageSize: number): T[] {
  const safePage = Math.max(1, page);
  const start = (safePage - 1) * pageSize;
  return rows.slice(start, start + pageSize);
}

export default function TablePagination({
  total,
  page,
  pageSize = 10,
  onPageChange,
}: {
  total: number;
  page: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(total, safePage * pageSize);

  const pages: number[] = [];
  const windowSize = 5;
  let from = Math.max(1, safePage - Math.floor(windowSize / 2));
  let to = Math.min(totalPages, from + windowSize - 1);
  from = Math.max(1, to - windowSize + 1);
  for (let i = from; i <= to; i += 1) pages.push(i);

  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginTop: 12, flexWrap: 'wrap' }}>
      <div style={{ fontSize: 12, color: '#64748b' }}>
        Menampilkan <strong style={{ color: '#0f172a' }}>{start}–{end}</strong> dari <strong style={{ color: '#0f172a' }}>{total}</strong> data
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <button type="button" className="wms-btn" style={{ minHeight: 34, padding: '6px 10px', fontSize: 12 }} onClick={() => onPageChange(safePage - 1)} disabled={safePage <= 1}>
          « Prev
        </button>
        {from > 1 && (
          <button type="button" className="wms-btn" style={{ minHeight: 34, padding: '6px 10px', fontSize: 12 }} onClick={() => onPageChange(1)}>1</button>
        )}
        {from > 2 && <span style={{ color: '#94a3b8', fontSize: 12 }}>…</span>}
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            className="wms-btn"
            onClick={() => onPageChange(p)}
            style={{ minHeight: 34, padding: '6px 10px', fontSize: 12, borderColor: p === safePage ? '#0f172a' : undefined, color: p === safePage ? '#0f172a' : undefined, background: p === safePage ? '#f8fafc' : undefined }}
          >
            {p}
          </button>
        ))}
        {to < totalPages - 1 && <span style={{ color: '#94a3b8', fontSize: 12 }}>…</span>}
        {to < totalPages && (
          <button type="button" className="wms-btn" style={{ minHeight: 34, padding: '6px 10px', fontSize: 12 }} onClick={() => onPageChange(totalPages)}>{totalPages}</button>
        )}
        <button type="button" className="wms-btn" style={{ minHeight: 34, padding: '6px 10px', fontSize: 12 }} onClick={() => onPageChange(safePage + 1)} disabled={safePage >= totalPages}>
          Next »
        </button>
      </div>
    </div>
  );
}
