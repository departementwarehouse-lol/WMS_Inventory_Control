'use client';

import { useEffect, useMemo, useState } from 'react';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import type { StockItem, WorkspaceSummary } from './types';
import { StatusPill, inputStyle, panel, tableStyle, td, th, buttonGhost } from './shared';

export default function StockTab({
  color,
  summary,
  stock,
}: {
  color: string;
  summary: WorkspaceSummary | null;
  stock: StockItem[];
}) {
  const [stockFilter, setStockFilter] = useState<'ALL' | 'AMAN' | 'MENIPIS' | 'HABIS'>('ALL');
  const [stockQ, setStockQ] = useState('');
  const [page, setPage] = useState(1);

  const filteredStock = useMemo(() => {
    const q = stockQ.trim().toLowerCase();
    return stock.filter((s) => {
      if (stockFilter !== 'ALL' && s.status !== stockFilter) return false;
      if (!q) return true;
      return s.kodeBarang.toLowerCase().includes(q) || (s.namaBarang || '').toLowerCase().includes(q);
    });
  }, [stock, stockFilter, stockQ]);

  useEffect(() => { setPage(1); }, [stockFilter, stockQ]);
  const pagedStock = paginate(filteredStock, page, 10);

  const metrics = [
    { label: 'Total SKU Aktif', value: summary?.totalSkuAktif ?? 0, accent: color },
    { label: 'SKU Menipis', value: summary?.jumlahMenipis ?? 0, accent: '#B45309' },
    { label: 'SKU Habis', value: summary?.jumlahHabis ?? 0, accent: '#B91C1C' },
    { label: 'DO Bulan Ini', value: summary?.totalDoBulanBerjalan ?? 0, accent: '#0f172a' },
    { label: 'Inbound Bulan Ini', value: summary?.totalInboundBulanBerjalan ?? 0, accent: '#0f172a' },
  ];

  return (
    <section style={{ marginTop: 14 }}>
      <div style={{ ...panel, padding: '12px 14px', marginBottom: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 0 }}>
          {metrics.map((m, idx) => (
            <div key={m.label} style={{ padding: '6px 12px', borderLeft: idx === 0 ? 'none' : '1px solid #eef2f7', minWidth: 0 }}>
              <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap' }}>{m.label}</div>
              <div style={{ marginTop: 4, fontSize: 22, fontWeight: 800, color: m.accent, lineHeight: 1.1 }}>{m.value}</div>
            </div>
          ))}
        </div>
      </div>

      <div style={panel}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', flex: 1 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600, minWidth: 150 }}>
              Status Stok
              <select value={stockFilter} onChange={(e) => setStockFilter(e.target.value as 'ALL' | 'AMAN' | 'MENIPIS' | 'HABIS')} style={inputStyle}>
                <option value="ALL">Semua</option>
                <option value="AMAN">Aman</option>
                <option value="MENIPIS">Menipis</option>
                <option value="HABIS">Habis</option>
              </select>
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600, flex: 1, minWidth: 220, maxWidth: 360 }}>
              Pencarian
              <input value={stockQ} onChange={(e) => setStockQ(e.target.value)} placeholder="Cari kode / nama barang..." style={inputStyle} />
            </label>
            {stockQ && <button type="button" style={buttonGhost} onClick={() => setStockQ('')}>Reset</button>}
          </div>
          <div style={{ fontSize: 12, color: '#64748b', paddingBottom: 8 }}>
            Menampilkan <strong style={{ color: '#0f172a' }}>{filteredStock.length}</strong> SKU
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={th}>Kode</th><th style={th}>Nama Barang</th><th style={th}>Satuan</th><th style={th}>Saldo</th><th style={th}>Min</th><th style={th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {pagedStock.length === 0 ? (
                <tr><td style={td} colSpan={6}><span style={{ color: '#6b7280' }}>Tidak ada data stok.</span></td></tr>
              ) : (
                pagedStock.map((r) => (
                  <tr key={r.kodeBarang}>
                    <td style={td}>{r.kodeBarang}</td>
                    <td style={td}>{r.namaBarang}</td>
                    <td style={td}>{r.satuan}</td>
                    <td style={{ ...td, fontWeight: 700 }}>{r.saldo}</td>
                    <td style={td}>{r.minStok}</td>
                    <td style={td}><StatusPill status={r.status} /></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          <TablePagination total={filteredStock.length} page={page} pageSize={10} onPageChange={setPage} />
        </div>
      </div>
    </section>
  );
}
