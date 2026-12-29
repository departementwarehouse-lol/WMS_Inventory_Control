'use client';

import { useEffect, useState } from 'react';
import { downloadCsv, downloadXlsx, type TabularRow } from '@/lib/import-export';
import ExportGsheetButton from '@/components/ui/ExportGsheetButton';
import ImportModal, { type ImportResult } from './ImportModal';
import {
  buttonGhost,
  buttonPrimary,
  inputStyle,
  panel,
  tableStyle,
  td,
  th,
} from './shared';
import type {
  PlanningPayload,
  ProjectionPayload,
  ToastTone,
  WarehouseEntity,
  WorkspaceUser,
} from './types';

function fmtNum(n: number, digits = 3): string {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: digits });
}

function fmtPct(n: number | null): string {
  if (n === null || !Number.isFinite(n)) return '—';
  return `${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}%`;
}

function fmtDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '—';
  return d.toLocaleString('id-ID', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function recBadgeStyle(rec: string): React.CSSProperties {
  if (rec === 'ORDER NOW') return { background: '#FBECEC', color: 'var(--danger)', border: '1px solid #FECACA' };
  if (rec === 'MONITOR') return { background: '#FBF4E6', color: '#D97706', border: '1px solid #FDE68A' };
  return { background: '#EDF7F1', color: 'var(--success)', border: '1px solid #BBF7D0' };
}

const chipStyle: React.CSSProperties = {
  display: 'inline-block',
  padding: '3px 9px',
  borderRadius: 999,
  fontSize: 11,
  fontWeight: 700,
  color: 'var(--text-muted)',
  background: 'var(--surface-muted)',
  border: '1px solid var(--border-subtle)',
};

const numTd: React.CSSProperties = {
  ...td,
  textAlign: 'right',
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
};

const labelStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  fontSize: 12,
  color: 'var(--text-subtle)',
  fontWeight: 600,
};

export function RopPlanningPanel({
  entity,
  color,
  busy,
  planning,
  appliedLeadTime,
  onApplyPlanning,
  pushToast,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  planning: PlanningPayload | null;
  appliedLeadTime: string;
  onApplyPlanning: (leadTimeOverride: string) => void;
  pushToast: (tone: ToastTone, message: string) => void;
}) {
  const [leadDraft, setLeadDraft] = useState(appliedLeadTime);
  useEffect(() => { setLeadDraft(appliedLeadTime); }, [appliedLeadTime]);

  const planningRows = planning?.rows ?? [];

  function exportPlanning(kind: 'csv' | 'xlsx') {
    if (!planning) return;
    const headers = [
      'Kode Barang', 'Nama Barang', 'Kategori', 'Satuan', 'Sisa Stok', 'Total Keluar 30 Hari',
      'Avg Demand/Hari', 'Lead Time (Hari)', 'Safety Stock', 'ROP', 'ROQ', 'Rekomendasi',
    ];
    const data = planning.rows.map((r) => [
      r.kodeBarang, r.namaBarang, r.kategori || '', r.satuan, r.sisaStok, r.totalOut30,
      r.avgDailyDemand, r.leadTimeHari, r.safetyStock, r.rop, r.roq, r.rekomendasi,
    ]);
    const filename = `rop_roq_${entity.toLowerCase()}_${planning.asOfDate || 'terkini'}`;
    if (kind === 'csv') downloadCsv(`${filename}.csv`, headers, data);
    else downloadXlsx(`${filename}.xlsx`, 'ROP-ROQ', headers, data);
    pushToast('success', `Export ${kind === 'csv' ? 'CSV' : 'Excel'} ROP/ROQ berhasil diunduh.`);
  }

  const leadSourceLabel =
    planning?.leadTimeSource === 'query'
      ? 'override manual'
      : planning?.leadTimeSource === 'pengajuan_order'
        ? 'rata-rata lama pengerjaan PO'
        : 'default 14 hari';

  return (
    <div style={panel}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
        <div>
          <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>ROP &amp; ROQ per SKU Aktif</div>
          <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 2 }}>
            Avg demand = qty keluar 30 hari terakhir ÷ 30 · ROP = ceil((avg × lead time) + safety stock) · ROQ = max(0, ceil((avg × 30) + safety stock − sisa stok))
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={chipStyle}>ORDER NOW: {planning?.summary.orderNow ?? 0}</span>
            <span style={chipStyle}>MONITOR: {planning?.summary.monitor ?? 0}</span>
            <span style={chipStyle}>AMAN: {planning?.summary.aman ?? 0}</span>
          </div>
          <button type="button" style={buttonGhost} onClick={() => exportPlanning('csv')} disabled={planningRows.length === 0}>Export CSV</button>
          <button type="button" style={buttonGhost} onClick={() => exportPlanning('xlsx')} disabled={planningRows.length === 0}>Export Excel</button>
          <ExportGsheetButton
            entity={entity}
            report="planning_rop"
            filters={{ asOfDate: planning?.asOfDate || undefined, leadTimeDays: appliedLeadTime ? Number(appliedLeadTime) : undefined }}
            disabled={planningRows.length === 0}
            style={buttonGhost}
            onToast={pushToast}
          />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 12, padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
        <label style={labelStyle}>
          Lead Time (hari)
          <input
            style={{ ...inputStyle, width: 110, minHeight: 34, height: 34, padding: '6px 10px' }}
            type="number"
            min={1}
            max={365}
            placeholder="Otomatis"
            value={leadDraft}
            onChange={(e) => setLeadDraft(e.target.value)}
          />
        </label>
        <button
          type="button"
          style={{ ...buttonPrimary(color), minHeight: 34, padding: '7px 12px' }}
          onClick={() => {
            const raw = leadDraft.trim();
            if (raw) {
              const n = Number(raw);
              if (!Number.isFinite(n) || n <= 0) {
                pushToast('error', 'Lead time harus berupa angka lebih dari 0.');
                return;
              }
            }
            onApplyPlanning(raw);
          }}
          disabled={busy}
        >
          Terapkan
        </button>
        <button
          type="button"
          style={{ ...buttonGhost, minHeight: 34, padding: '7px 12px' }}
          onClick={() => { setLeadDraft(''); onApplyPlanning(''); }}
          disabled={busy}
        >
          Reset Otomatis
        </button>
        <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginLeft: 'auto' }}>
          Lead time aktif: <b>{planning?.leadTimeHari ?? 14} hari</b> ({leadSourceLabel})
          {planning?.demandWindow ? ` · jendela demand ${planning.demandWindow.from} s.d. ${planning.demandWindow.to}` : ''}
        </div>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={tableStyle}>
          <thead>
            <tr>
              <th style={th}>Kode</th>
              <th style={th}>Nama</th>
              <th style={th}>Satuan</th>
              <th style={{ ...th, textAlign: 'right' }}>Sisa Stok</th>
              <th style={{ ...th, textAlign: 'right' }}>Out 30 Hari</th>
              <th style={{ ...th, textAlign: 'right' }}>Avg/Hari</th>
              <th style={{ ...th, textAlign: 'right' }}>Lead</th>
              <th style={{ ...th, textAlign: 'right' }}>Safety</th>
              <th style={{ ...th, textAlign: 'right' }}>ROP</th>
              <th style={{ ...th, textAlign: 'right' }}>ROQ</th>
              <th style={th}>Rekomendasi</th>
            </tr>
          </thead>
          <tbody>
            {planningRows.length === 0 ? (
              <tr>
                <td style={td} colSpan={11}>
                  <span style={{ color: 'var(--text-subtle)' }}>{busy ? 'Memuat perencanaan…' : 'Belum ada SKU aktif untuk dihitung.'}</span>
                </td>
              </tr>
            ) : (
              planningRows.map((r) => (
                <tr key={r.kodeBarang}>
                  <td style={td}>{r.kodeBarang}</td>
                  <td style={{ ...td, whiteSpace: 'normal' }}>{r.namaBarang || '-'}</td>
                  <td style={td}>{r.satuan}</td>
                  <td style={numTd}>{fmtNum(r.sisaStok)}</td>
                  <td style={numTd}>{fmtNum(r.totalOut30)}</td>
                  <td style={numTd}>{fmtNum(r.avgDailyDemand)}</td>
                  <td style={numTd}>{fmtNum(r.leadTimeHari, 0)}</td>
                  <td style={numTd}>{fmtNum(r.safetyStock)}</td>
                  <td style={{ ...numTd, fontWeight: 700 }}>{fmtNum(r.rop)}</td>
                  <td style={{ ...numTd, fontWeight: 700 }}>{fmtNum(r.roq)}</td>
                  <td style={td}>
                    <span style={{ ...recBadgeStyle(r.rekomendasi), display: 'inline-block', padding: '4px 9px', borderRadius: 999, fontSize: 11, fontWeight: 800, whiteSpace: 'nowrap' }}>
                      {r.rekomendasi}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ProjectionPlanningPanel({
  entity,
  color,
  busy,
  user,
  projection,
  projectionPeriode,
  onProjectionPeriodeChange,
  onImportProjection,
  pushToast,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  user: WorkspaceUser;
  projection: ProjectionPayload | null;
  projectionPeriode: string;
  onProjectionPeriodeChange: (v: string) => void;
  onImportProjection: (rows: TabularRow[]) => Promise<ImportResult>;
  pushToast: (tone: ToastTone, message: string) => void;
}) {
  const viewer = String(user?.role || '').trim().toUpperCase() === 'VIEWER';
  const [importOpen, setImportOpen] = useState(false);
  const projectionRows = projection?.rows ?? [];

  function exportProjection(kind: 'csv' | 'xlsx') {
    if (!projection) return;
    const headers = ['Periode', 'Kode Barang', 'Nama Barang', 'Satuan', 'Sisa Stok', 'Qty Proyeksi', 'Coverage (%)', 'Catatan', 'Updated By', 'Updated At'];
    const data = projection.rows.map((r) => [
      r.periode, r.kodeBarang, r.namaBarang || '', r.satuan || '', r.sisaStok, r.qtyProyeksi, r.coveragePercent ?? '', r.catatan || '', r.updatedBy || '', r.updatedAt || '',
    ]);
    const filename = `proyeksi_stock_${entity.toLowerCase()}_${projection.periode}`;
    if (kind === 'csv') downloadCsv(`${filename}.csv`, headers, data);
    else downloadXlsx(`${filename}.xlsx`, 'Proyeksi Stock', headers, data);
    pushToast('success', `Export ${kind === 'csv' ? 'CSV' : 'Excel'} proyeksi berhasil diunduh.`);
  }

  return (
    <>
      <div style={panel}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap', marginBottom: 10 }}>
          <div>
            <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>Proyeksi Stock &amp; Stock Available</div>
            <div style={{ fontSize: 11, color: 'var(--text-subtle)', marginTop: 2 }}>
              Proyeksi kebutuhan qty per SKU per bulan (YYYY-MM). Stock Available = total sisa stok ÷ total qty proyeksi × 100%.
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <label style={labelStyle}>
              Periode
              <input type="month" className="wms-input" value={projectionPeriode} onChange={(e) => onProjectionPeriodeChange(e.target.value)} style={{ width: 150, minHeight: 34, padding: '6px 10px' }} />
            </label>
            {!viewer && (
              <button type="button" style={{ ...buttonPrimary(color), minHeight: 34, padding: '7px 12px' }} onClick={() => setImportOpen(true)} disabled={busy}>
                Import Proyeksi
              </button>
            )}
            <button type="button" style={buttonGhost} onClick={() => exportProjection('csv')} disabled={projectionRows.length === 0}>Export CSV</button>
            <button type="button" style={buttonGhost} onClick={() => exportProjection('xlsx')} disabled={projectionRows.length === 0}>Export Excel</button>
            <ExportGsheetButton
              entity={entity}
              report="planning_projection"
              filters={{ periode: projectionPeriode, month: projectionPeriode }}
              disabled={projectionRows.length === 0}
              style={buttonGhost}
              onToast={pushToast}
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10, marginBottom: 12 }}>
          <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
            <div style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 700 }}>TOTAL SISA STOK (SKU AKTIF)</div>
            <div style={{ marginTop: 4, fontSize: 18, fontWeight: 800, color: 'var(--text-main)', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(projection?.totalSisaStok ?? 0)}</div>
          </div>
          <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
            <div style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 700 }}>TOTAL QTY PROYEKSI ({projection?.periode || projectionPeriode})</div>
            <div style={{ marginTop: 4, fontSize: 18, fontWeight: 800, color: 'var(--text-main)', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(projection?.totalQtyProyeksi ?? 0)}</div>
          </div>
          <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
            <div style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 700 }}>STOCK AVAILABLE (%)</div>
            <div style={{ marginTop: 4, fontSize: 18, fontWeight: 800, color, fontVariantNumeric: 'tabular-nums' }}>{fmtPct(projection?.stockAvailablePercent ?? null)}</div>
            {(projection?.totalQtyProyeksi ?? 0) <= 0 ? (
              <div style={{ marginTop: 2, fontSize: 10, color: 'var(--text-subtle)' }}>Belum ada proyeksi pada periode ini.</div>
            ) : projection?.stockAvailableActualPercent != null && projection.stockAvailableActualPercent > 100 ? (
              <div style={{ marginTop: 2, fontSize: 10, color: 'var(--text-subtle)' }}>Aktual {fmtPct(projection.stockAvailableActualPercent)} (ditampilkan maks. 100%)</div>
            ) : null}
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={th}>Kode</th>
                <th style={th}>Nama</th>
                <th style={th}>Satuan</th>
                <th style={{ ...th, textAlign: 'right' }}>Sisa Stok</th>
                <th style={{ ...th, textAlign: 'right' }}>Qty Proyeksi</th>
                <th style={{ ...th, textAlign: 'right' }}>Coverage</th>
                <th style={th}>Catatan</th>
                <th style={th}>Diperbarui</th>
              </tr>
            </thead>
            <tbody>
              {projectionRows.length === 0 ? (
                <tr>
                  <td style={td} colSpan={8}>
                    <span style={{ color: 'var(--text-subtle)' }}>{busy ? 'Memuat proyeksi…' : `Belum ada data proyeksi untuk periode ${projectionPeriode}. Gunakan tombol Import Proyeksi.`}</span>
                  </td>
                </tr>
              ) : (
                projectionRows.map((r) => (
                  <tr key={`${r.periode}-${r.kodeBarang}`}>
                    <td style={td}>{r.kodeBarang}</td>
                    <td style={{ ...td, whiteSpace: 'normal' }}>{r.namaBarang || '-'}</td>
                    <td style={td}>{r.satuan || '-'}</td>
                    <td style={numTd}>{fmtNum(r.sisaStok)}</td>
                    <td style={{ ...numTd, fontWeight: 700 }}>{fmtNum(r.qtyProyeksi)}</td>
                    <td style={numTd}>{fmtPct(r.coveragePercent)}</td>
                    <td style={{ ...td, whiteSpace: 'normal' }}>{r.catatan || '-'}</td>
                    <td style={{ ...td, whiteSpace: 'normal', fontSize: 11, color: 'var(--text-subtle)' }}>
                      {fmtDateTime(r.updatedAt)}{r.updatedBy ? ` · ${r.updatedBy}` : ''}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ImportModal
        open={importOpen}
        title="Import Proyeksi Stock"
        description="Upload CSV/XLSX dengan kolom periode, kode_barang, qty_proyeksi, catatan. Maksimal 1000 baris. Data periode + SKU yang sama akan diperbarui (upsert)."
        templateName="template_import_proyeksi_stock"
        templateHeaders={['periode', 'kode_barang', 'qty_proyeksi', 'catatan']}
        templateRows={[[projectionPeriode || '2026-01', 'SKU-001', 100, 'Contoh proyeksi bulanan']]}
        onClose={() => setImportOpen(false)}
        onImport={onImportProjection}
        busy={busy}
      />
    </>
  );
}

export default function PlanningTab({
  entity,
  color,
  busy,
  user,
  planning,
  projection,
  appliedLeadTime,
  onApplyPlanning,
  projectionPeriode,
  onProjectionPeriodeChange,
  onReload,
  onImportProjection,
  pushToast,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  user: WorkspaceUser;
  planning: PlanningPayload | null;
  projection: ProjectionPayload | null;
  appliedLeadTime: string;
  onApplyPlanning: (leadTimeOverride: string) => void;
  projectionPeriode: string;
  onProjectionPeriodeChange: (v: string) => void;
  onReload: () => void;
  onImportProjection: (rows: TabularRow[]) => Promise<ImportResult>;
  pushToast: (tone: ToastTone, message: string) => void;
}) {
  const entityName = entity === 'EPIC' ? 'CV. EPIC' : 'PT. GEA';
  return (
    <section style={{ marginTop: 14, display: 'grid', gap: 12 }}>
      <div style={{ ...panel, padding: '12px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-main)' }}>Perencanaan (ROP/ROQ &amp; Proyeksi)</div>
          <span style={{ fontSize: 10, fontWeight: 800, color, background: 'var(--surface)7ed', border: '1px solid var(--brand-border)', borderRadius: 999, padding: '2px 8px' }}>{entityName}</span>
          {busy ? <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>Memuat…</span> : null}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {planning?.generatedAt ? <span style={{ fontSize: 11, color: 'var(--text-subtle)' }}>Data per {planning.asOfDate} · {fmtDateTime(planning.generatedAt)}</span> : null}
          <button type="button" className="wms-btn" onClick={onReload} disabled={busy} style={{ minHeight: 34, padding: '6px 10px', borderColor: color, color }}>↻ Muat Ulang</button>
        </div>
      </div>

      <RopPlanningPanel entity={entity} color={color} busy={busy} planning={planning} appliedLeadTime={appliedLeadTime} onApplyPlanning={onApplyPlanning} pushToast={pushToast} />
      <ProjectionPlanningPanel entity={entity} color={color} busy={busy} user={user} projection={projection} projectionPeriode={projectionPeriode} onProjectionPeriodeChange={onProjectionPeriodeChange} onImportProjection={onImportProjection} pushToast={pushToast} />
    </section>
  );
}
