'use client';

import type { ReportsPayload, WarehouseEntity } from './types';
import { buttonGhost, buttonPrimary, inputStyle, kpiGrid, panel } from './shared';

function fmtNum(n: number) {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}
function fmtRupiah(n: number) {
  if (!Number.isFinite(n)) return 'Rp 0';
  return `Rp ${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
}
function entityLabel(entity: WarehouseEntity) {
  return entity === 'EPIC' ? 'CV EPIC' : 'PT GEA';
}
function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const content = [headers, ...rows].map((r) => r.map(esc).join(',')).join('\n');
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ReportsTab({
  entity, color, busy, data, month, fromDate, toDate, allDates,
  onMonthChange, onFromDateChange, onToDateChange, onAllDates, onReload, pushToast,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  data: ReportsPayload | null;
  month: string;
  fromDate: string;
  toDate: string;
  allDates: boolean;
  onMonthChange: (v: string) => void;
  onFromDateChange: (v: string) => void;
  onToDateChange: (v: string) => void;
  onAllDates: () => void;
  onReload: () => void;
  pushToast: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
}) {
  const inbound = data?.inbound ?? { total: 0, pendingQc: 0, passed: 0, rejected: 0, totalQty: 0 };
  const outbound = data?.outbound ?? { totalDo: 0, dalamProses: 0, delivered: 0, otdOnTime: 0, otdDelay: 0, otdPercent: 0 };
  const opname = data?.opname ?? { total: 0, open: 0, approved: 0, cancelled: 0, totalSelisihApproved: 0 };
  const procurement = data?.procurement ?? { total: 0, pending: 0, approved: 0, ordered: 0, received: 0, rejected: 0 };
  const stok = data?.stok ?? { totalSku: 0, totalQty: 0, totalNilaiFifo: 0 };

  const periodLabel = allDates
    ? 'Semua Periode'
    : fromDate || toDate
      ? `${fromDate || '(awal)'} s/d ${toDate || '(akhir)'}`
      : month || 'Semua Periode';

  const waText = [
    '*LAPORAN OPERASIONAL WMS*',
    `Entitas: ${entityLabel(entity)}`,
    `Periode: ${periodLabel}`,
    '',
    '*INBOUND & QC*',
    `- Total transaksi: ${fmtNum(inbound.total)}`,
    `- Menunggu QC: ${fmtNum(inbound.pendingQc)}`,
    `- Passed: ${fmtNum(inbound.passed)} · Rejected: ${fmtNum(inbound.rejected)}`,
    `- Total qty lolos QC: ${fmtNum(inbound.totalQty)}`,
    '',
    '*OUTBOUND DO*',
    `- Total No DO unik: ${fmtNum(outbound.totalDo)}`,
    `- Dalam proses: ${fmtNum(outbound.dalamProses)} · Delivered: ${fmtNum(outbound.delivered)}`,
    `- KPI OTD: ${fmtNum(outbound.otdPercent)}% (${fmtNum(outbound.otdOnTime)} on-time · ${fmtNum(outbound.otdDelay)} delay)`,
    '',
    '*STOCK OPNAME*',
    `- Total: ${fmtNum(opname.total)} · Open: ${fmtNum(opname.open)} · Approved: ${fmtNum(opname.approved)} · Cancelled: ${fmtNum(opname.cancelled)}`,
    `- Total selisih approved: ${fmtNum(opname.totalSelisihApproved)}`,
    '',
    '*PROCUREMENT*',
    `- Total dokumen: ${fmtNum(procurement.total)} · Menunggu approval: ${fmtNum(procurement.pending)}`,
    `- Approved: ${fmtNum(procurement.approved)} · Ordered: ${fmtNum(procurement.ordered)} · Received: ${fmtNum(procurement.received)} · Rejected: ${fmtNum(procurement.rejected)}`,
    '',
    '*VALUASI STOK (FIFO)*',
    `- Total nilai FIFO: ${fmtRupiah(stok.totalNilaiFifo)}`,
    `- Total SKU: ${fmtNum(stok.totalSku)} · Total qty: ${fmtNum(stok.totalQty)}`,
  ].join('\n');

  function exportCsv() {
    downloadCsv(
      `laporan_${entity.toLowerCase()}_${allDates ? 'semua' : `${fromDate || month}_sd_${toDate || month}`}.csv`,
      ['Modul', 'Metrik', 'Nilai'],
      [
        ['Periode', 'Label', periodLabel],
        ['Inbound', 'Total transaksi', inbound.total],
        ['Inbound', 'Pending QC', inbound.pendingQc],
        ['Inbound', 'Passed', inbound.passed],
        ['Inbound', 'Rejected', inbound.rejected],
        ['Inbound', 'Total qty lolos QC', inbound.totalQty],
        ['Outbound', 'Total No DO unik', outbound.totalDo],
        ['Outbound', 'Dalam proses', outbound.dalamProses],
        ['Outbound', 'Delivered', outbound.delivered],
        ['Outbound', 'OTD on-time', outbound.otdOnTime],
        ['Outbound', 'OTD delay', outbound.otdDelay],
        ['Outbound', 'OTD percent', outbound.otdPercent],
        ['Opname', 'Total', opname.total],
        ['Opname', 'Open', opname.open],
        ['Opname', 'Approved', opname.approved],
        ['Opname', 'Cancelled', opname.cancelled],
        ['Opname', 'Total selisih approved', opname.totalSelisihApproved],
        ['Procurement', 'Total', procurement.total],
        ['Procurement', 'Pending approval', procurement.pending],
        ['Procurement', 'Approved', procurement.approved],
        ['Procurement', 'Ordered', procurement.ordered],
        ['Procurement', 'Received', procurement.received],
        ['Procurement', 'Rejected', procurement.rejected],
        ['Stok FIFO', 'Total SKU', stok.totalSku],
        ['Stok FIFO', 'Total qty', stok.totalQty],
        ['Stok FIFO', 'Total nilai FIFO', stok.totalNilaiFifo],
      ]
    );
    pushToast('success', 'Export CSV ringkasan berhasil diunduh.');
  }

  async function copyWhatsApp() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(waText);
      } else {
        const ta = document.createElement('textarea');
        ta.value = waText;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      pushToast('success', 'Laporan WhatsApp disalin ke clipboard.');
    } catch {
      pushToast('error', 'Gagal menyalin laporan WhatsApp.');
    }
  }

  return (
    <section style={{ marginTop: 14 }}>
      <style>{`
        @media print {
          .no-print { display: none !important; }
          .wms-shell-sidebar, .wms-shell-topbar { display: none !important; }
          .wms-shell-main { margin-left: 0 !important; }
          .wms-shell-content { padding: 0 !important; }
          body { background: #fff !important; }
          .report-card { break-inside: avoid; }
        }
      `}</style>

      <div style={{ ...panel, marginBottom: 12 }} className="no-print">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={{ ...filterLabel }}>
            Bulan
            <input style={{ ...inputStyle, width: 150 }} type="month" value={month} onChange={(e) => onMonthChange(e.target.value)} />
          </label>
          <label style={filterLabel}>
            Dari
            <input style={{ ...inputStyle, width: 145 }} type="date" value={fromDate} onChange={(e) => onFromDateChange(e.target.value)} />
          </label>
          <label style={filterLabel}>
            Sampai
            <input style={{ ...inputStyle, width: 145 }} type="date" value={toDate} onChange={(e) => onToDateChange(e.target.value)} />
          </label>
          <button type="button" style={{ ...buttonGhost, ...(allDates ? { borderColor: color, color, background: '#fff7ed' } : {}) }} onClick={onAllDates} disabled={busy}>Semua Periode</button>
          <button type="button" style={buttonGhost} onClick={onReload} disabled={busy}>{busy ? 'Memuat...' : 'Muat Ulang'}</button>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 10 }}>
        <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>
          Ringkasan terpadu · {entityLabel(entity)} · <b style={{ color: '#0f172a' }}>{periodLabel}</b>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }} className="no-print">
          <button type="button" style={buttonGhost} onClick={exportCsv} disabled={busy || !data}>Export CSV Ringkasan</button>
          <button type="button" style={buttonGhost} onClick={() => void copyWhatsApp()} disabled={busy || !data}>Salin Laporan WhatsApp</button>
          <button type="button" style={buttonPrimary(color)} onClick={() => window.print()} disabled={busy || !data}>Cetak / PDF</button>
        </div>
      </div>

      <div style={{ ...kpiGrid, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
        <KpiCard label="VALUASI STOK (FIFO)" value={fmtRupiah(stok.totalNilaiFifo)} sub={`${fmtNum(stok.totalSku)} SKU · ${fmtNum(stok.totalQty)} unit`} accent="#047857" />
        <KpiCard label="INBOUND & QC" value={fmtNum(inbound.total)} sub={`${fmtNum(inbound.pendingQc)} menunggu QC · ${fmtNum(inbound.passed)} passed · ${fmtNum(inbound.rejected)} rejected`} accent="#C2410C" />
        <KpiCard label="OUTBOUND DO" value={fmtNum(outbound.totalDo)} sub={`KPI OTD ${fmtNum(outbound.otdPercent)}% · ${fmtNum(outbound.otdOnTime)} on-time · ${fmtNum(outbound.otdDelay)} delay`} accent="#1D4ED8" />
        <KpiCard label="STOCK OPNAME" value={fmtNum(opname.approved)} sub={`approved · selisih ${fmtNum(opname.totalSelisihApproved)} · ${fmtNum(opname.open)} open`} accent="#7C3AED" />
        <KpiCard label="PROCUREMENT" value={fmtNum(procurement.total)} sub={`${fmtNum(procurement.pending)} menunggu approval · ${fmtNum(procurement.approved)} approved`} accent="#B45309" />
      </div>
    </section>
  );
}

function KpiCard({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent: string }) {
  return (
    <div style={{ ...panel, padding: '14px 16px', minWidth: 0 }} className="report-card">
      <div style={{ fontSize: 11, letterSpacing: '0.05em', color: '#64748b', fontWeight: 700 }}>{label}</div>
      <div style={{ marginTop: 6, fontSize: 24, fontWeight: 800, color: accent, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{value}</div>
      {sub ? <div style={{ marginTop: 4, fontSize: 11, color: '#64748b', fontWeight: 600 }}>{sub}</div> : null}
    </div>
  );
}

const filterLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600 };
