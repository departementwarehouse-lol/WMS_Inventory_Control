'use client';

import { useMemo, useState } from 'react';
import type { StockItem, WorkspaceSummary } from './types';
import { KpiCard, StatusPill, controlLabel, inputStyle, kpiGrid, panel, tableStyle, td, th } from './shared';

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

  const filteredStock = useMemo(() => {
    const q = stockQ.trim().toLowerCase();
    return stock.filter((s) => {
      if (stockFilter !== 'ALL' && s.status !== stockFilter) return false;
      if (!q) return true;
      return s.kodeBarang.toLowerCase().includes(q) || (s.namaBarang || '').toLowerCase().includes(q);
    });
  }, [stock, stockFilter, stockQ]);

  return (
    <section style={{ marginTop: 14 }}>
      <div style={kpiGrid}>
        <KpiCard label="Total SKU Aktif" value={summary?.totalSkuAktif ?? 0} accent={color} />
        <KpiCard label="SKU Menipis" value={summary?.jumlahMenipis ?? 0} accent="#B45309" />
        <KpiCard label="SKU Habis" value={summary?.jumlahHabis ?? 0} accent="#B91C1C" />
        <KpiCard label="DO Bulan Ini" value={summary?.totalDoBulanBerjalan ?? 0} accent="#111827" />
        <KpiCard label="Inbound Bulan Ini" value={summary?.totalInboundBulanBerjalan ?? 0} accent="#111827" />
      </div>
      <div style={{ ...panel, marginTop: 12 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={controlLabel}>
            Filter Status
            <select value={stockFilter} onChange={(e) => setStockFilter(e.target.value as 'ALL' | 'AMAN' | 'MENIPIS' | 'HABIS')} style={inputStyle}>
              <option value="ALL">Semua</option>
              <option value="AMAN">Aman</option>
              <option value="MENIPIS">Menipis</option>
              <option value="HABIS">Habis</option>
            </select>
          </label>
          <label style={{ ...controlLabel, flex: 1, minWidth: 220 }}>
            Cari Kode/Nama Barang
            <input value={stockQ} onChange={(e) => setStockQ(e.target.value)} placeholder="Kode atau nama..." style={inputStyle} />
          </label>
        </div>
        <div style={{ overflowX: 'auto', marginTop: 10 }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={th}>Kode</th><th style={th}>Nama Barang</th><th style={th}>Satuan</th><th style={th}>Saldo</th><th style={th}>Min</th><th style={th}>Status</th>
              </tr>
            </thead>
            <tbody>
              {filteredStock.length === 0 ? (
                <tr><td style={td} colSpan={6}><span style={{ color: '#6b7280' }}>Tidak ada data stok.</span></td></tr>
              ) : (
                filteredStock.map((r) => (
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
        </div>
      </div>
    </section>
  );
}
