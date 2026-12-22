'use client';

import { useEffect, useMemo, useState } from 'react';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import type { InboundCounts, InboundItem, InboundKpi, StockItem, WarehouseEntity, WorkspaceUser } from './types';
import type { TabularRow } from '@/lib/import-export';
import ImportModal from './ImportModal';
import { Field, StatusPill, buttonGhost, buttonPrimary, formGrid, inputStyle, kpiGrid, panel, tableStyle, td, th, todayWitaIso } from './shared';

type InboundForm = {
  noDokumen: string; tanggal: string; supplier: string; kodeBarang: string; namaBarang: string;
  qtyDiterima: string; qtyLolosQc: string; qtyReject: string; statusQc: string; catatan: string;
};

type QcForm = {
  id: number; tanggal: string; qtyDiterima: string; qtyLolosQc: string; qtyReject: string;
  statusQc: string; pic: string; catatan: string;
};

export type InboundQcPayload = {
  id: number;
  tanggal: string;
  qtyDiterima: number;
  qtyLolosQc: number;
  qtyReject: number;
  statusQc: string;
  pic: string;
  catatan: string;
};

function makeEmptyForm(): InboundForm {
  return { noDokumen: '', tanggal: todayWitaIso(), supplier: '', kodeBarang: '', namaBarang: '', qtyDiterima: '', qtyLolosQc: '', qtyReject: '0', statusQc: 'PASSED', catatan: '' };
}

function fmtNum(n: number) {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}
function fmtRupiah(n: number) {
  if (!Number.isFinite(n)) return 'Rp 0';
  return `Rp ${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
}

function QcStatusPill({ status }: { status: string }) {
  if (String(status || '').toUpperCase() === 'PENDING_QC') {
    return (
      <span style={{ display: 'inline-block', padding: '5px 10px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: '#D97706', background: '#FEF3C7', border: '1px solid #FDE68A' }}>
        PENDING_QC
      </span>
    );
  }
  return <StatusPill status={status} />;
}

export default function InboundTab({
  color, busy, rows, query, onQueryChange, onSearch, onSubmit, onQcSubmit, stockOptions, user,
  kpi, counts, statusFilter, onStatusChange, fromDate, toDate, onFromDateChange, onToDateChange, onResetDate, onImport,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  rows: InboundItem[];
  query: string;
  onQueryChange: (v: string) => void;
  onSearch: () => void;
  onSubmit: (form: InboundForm) => Promise<boolean>;
  onQcSubmit: (payload: InboundQcPayload) => Promise<boolean>;
  stockOptions: StockItem[];
  user: WorkspaceUser;
  kpi: InboundKpi;
  counts: InboundCounts;
  statusFilter: string;
  onStatusChange: (v: string) => void;
  fromDate: string;
  toDate: string;
  onFromDateChange: (v: string) => void;
  onToDateChange: (v: string) => void;
  onResetDate: () => void;
  onImport: (rows: TabularRow[]) => Promise<{ success: number; failed: number; errors?: string[] }>;
}) {
  const viewer = String(user?.role || '').toUpperCase() === 'VIEWER';
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [form, setForm] = useState<InboundForm>(makeEmptyForm);
  const [page, setPage] = useState(1);
  const [qcRow, setQcRow] = useState<InboundItem | null>(null);
  const [qcForm, setQcForm] = useState<QcForm | null>(null);
  const [quick, setQuick] = useState<{ mode: 'putaway' | 'karantina'; row: InboundItem } | null>(null);
  useEffect(() => { setPage(1); }, [query, rows]);

  const skuOptions = useMemo<SearchableOption[]>(() => {
    return stockOptions.map((s) => ({
      value: s.kodeBarang,
      label: `${s.kodeBarang} — ${s.namaBarang}`,
      subLabel: `Stok Aktif: ${s.saldo} ${s.satuan || 'Pcs'}`,
      keywords: `${s.namaBarang} ${s.kodeBarang}`,
    }));
  }, [stockOptions]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const ok = await onSubmit(form);
    if (ok) {
      setForm(makeEmptyForm());
      setOpen(false);
    }
  }

  function openQc(r: InboundItem) {
    setQcRow(r);
    setQcForm({
      id: r.id,
      tanggal: r.tanggal || todayWitaIso(),
      qtyDiterima: String(Number(r.qtyDiterima) > 0 ? r.qtyDiterima : (r.qtyTarget ?? 0)),
      qtyLolosQc: String(r.qtyLolosQc ?? 0),
      qtyReject: String(r.qtyReject ?? 0),
      statusQc: r.statusQc || 'PENDING_QC',
      pic: r.pic || user?.namaLengkap || '',
      catatan: r.catatan || '',
    });
  }

  async function handleQcSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!qcForm) return;
    const payload: InboundQcPayload = {
      id: qcForm.id,
      tanggal: qcForm.tanggal,
      qtyDiterima: Number(qcForm.qtyDiterima),
      qtyLolosQc: Number(qcForm.qtyLolosQc),
      qtyReject: qcForm.qtyReject === '' ? 0 : Number(qcForm.qtyReject),
      statusQc: qcForm.statusQc,
      pic: qcForm.pic,
      catatan: qcForm.catatan,
    };
    const ok = await onQcSubmit(payload);
    if (ok) {
      setQcRow(null);
      setQcForm(null);
    }
  }

  async function submitQuickAction() {
    if (!quick) return;
    const r = quick.row;
    const qtyDiterima = Number(r.qtyDiterima) > 0 ? Number(r.qtyDiterima) : Number(r.qtyTarget ?? 0);
    const qtyReject = quick.mode === 'karantina' ? Math.max(0, Number(r.qtyReject || 0) || qtyDiterima) : 0;
    const qtyLolosQc = quick.mode === 'putaway' ? Math.max(0, qtyDiterima - qtyReject) : Math.max(0, qtyDiterima - qtyReject);
    const payload: InboundQcPayload = {
      id: r.id,
      tanggal: r.tanggal || todayWitaIso(),
      qtyDiterima,
      qtyLolosQc: quick.mode === 'putaway' ? (Number(r.qtyLolosQc) > 0 ? Number(r.qtyLolosQc) : qtyDiterima) : 0,
      qtyReject: quick.mode === 'putaway' ? Number(r.qtyReject || 0) : (qtyDiterima > 0 ? qtyDiterima : Number(r.qtyReject || 0)),
      statusQc: quick.mode === 'putaway' ? 'PASSED' : 'REJECTED',
      pic: r.pic || user?.namaLengkap || '',
      catatan: quick.mode === 'putaway'
        ? [r.catatan || '', '[Putaway selesai via web]'].filter(Boolean).join(' ').trim()
        : [r.catatan || '', '[Dipindahkan ke karantina via web]'].filter(Boolean).join(' ').trim(),
    };
    const ok = await onQcSubmit(payload);
    if (ok) setQuick(null);
  }

  const paged = paginate(rows, page, 10);

  const statusTabs = [
    { value: '', label: 'Semua', count: counts?.ALL ?? 0 },
    { value: 'PUTAWAY_QUEUE', label: 'Antrean Putaway', count: counts?.PUTAWAY_QUEUE ?? ((counts?.PENDING_QC ?? 0) + (counts?.PENDING_PUTAWAY ?? 0)) },
    { value: 'KARANTINA', label: 'Karantina', count: counts?.KARANTINA ?? ((counts?.PARTIAL ?? 0) + (counts?.REJECTED ?? 0)) },
    { value: 'PASSED', label: 'Lolos QC', count: counts?.PASSED ?? 0 },
  ];

  return (
    <section style={{ marginTop: 14 }}>
      <div style={{ ...kpiGrid, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 12 }}>
        {[
          { label: 'ANTREAN PUTAWAY', value: fmtNum(kpi?.pendingQc ?? 0), accent: '#D97706' },
          { label: 'TOTAL QC PASS', value: fmtNum(kpi?.totalLolosQc ?? 0), accent: 'var(--success)' },
          { label: 'TOTAL KARANTINA', value: fmtNum(kpi?.totalReject ?? 0), accent: 'var(--danger)' },
          { label: 'SUPPLIER', value: fmtNum(kpi?.totalSupplier ?? 0), accent: '#0B419C' },
        ].map((k) => (
          <div key={k.label} style={{ ...panel, padding: '14px 16px', minWidth: 0 }}>
            <div style={{ fontSize: 11, letterSpacing: '0.05em', color: 'var(--text-subtle)', fontWeight: 700 }}>{k.label}</div>
            <div style={{ marginTop: 6, fontSize: 24, fontWeight: 800, color: k.accent, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{k.value}</div>
          </div>
        ))}
      </div>

      <div style={panel}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 10 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', flex: 1 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600, flex: 1, minWidth: 220, maxWidth: 360 }}>
              Pencarian
              <input style={inputStyle} placeholder="Cari No PO, supplier, SKU..." value={query} onChange={(e) => onQueryChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSearch(); } }} />
            </label>
            <label style={filterLabel}>
              Dari
              <input style={{ ...inputStyle, width: 150 }} type="date" value={fromDate} onChange={(e) => onFromDateChange(e.target.value)} />
            </label>
            <label style={filterLabel}>
              Sampai
              <input style={{ ...inputStyle, width: 150 }} type="date" value={toDate} onChange={(e) => onToDateChange(e.target.value)} />
            </label>
            <button style={buttonGhost} onClick={onSearch} disabled={busy} type="button">Cari</button>
            <button style={buttonGhost} onClick={onResetDate} disabled={busy} type="button">Semua</button>
          </div>
          {!viewer && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button style={buttonGhost} onClick={() => setImportOpen(true)} disabled={busy} type="button">Import Data</button>
              <button style={buttonPrimary(color)} onClick={() => setOpen(true)} disabled={busy} type="button">+ Input Inbound</button>
            </div>
          )}
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
          {statusTabs.map((t) => {
            const active = (statusFilter || '') === t.value;
            return (
              <button
                key={t.value || 'ALL'}
                type="button"
                onClick={() => onStatusChange(t.value)}
                disabled={busy}
                style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '7px 11px', borderRadius: 999, border: `1px solid ${active ? color : 'var(--border-strong)'}`, background: active ? 'var(--surface)7ed' : 'var(--surface)', color: active ? color : 'var(--text-muted)', fontSize: 12, fontWeight: 700, cursor: 'pointer', minHeight: 34 }}
              >
                {t.label}
                <span style={{ minWidth: 20, textAlign: 'center', padding: '1px 7px', borderRadius: 999, fontSize: 10, fontWeight: 800, background: active ? color : 'var(--border-subtle)', color: active ? 'var(--surface)' : 'var(--text-muted)' }}>{fmtNum(t.count ?? 0)}</span>
              </button>
            );
          })}
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={th}>Tanggal</th>
                <th style={th}>No Dokumen</th>
                <th style={th}>Supplier</th>
                <th style={th}>Kode</th>
                <th style={th}>Nama</th>
                <th style={{ ...th, textAlign: 'right' }}>Target</th>
                <th style={{ ...th, textAlign: 'right' }}>Lolos QC</th>
                <th style={{ ...th, textAlign: 'right' }}>Reject</th>
                <th style={th}>Status</th>
                <th style={th}>PIC</th>
                <th style={th}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {paged.length === 0 ? (
                <tr><td style={td} colSpan={11}><span style={{ color: 'var(--text-subtle)' }}>Belum ada data inbound.</span></td></tr>
              ) : paged.map((r) => {
                const statusUpper = String(r.statusQc || '').toUpperCase();
                const pendingQc = statusUpper === 'PENDING_QC' || statusUpper === 'PENDING_PUTAWAY';
                return (
                  <tr key={r.id}>
                    <td style={td}>{r.tanggal}</td>
                    <td style={td}>
                      <div>{r.noDokumen}</div>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 4, flexWrap: 'wrap' }}>
                        {r.pengajuanId ? (
                          <span style={{ fontSize: 10, fontWeight: 700, color: '#0B419C', background: 'var(--brand-soft)', border: '1px solid var(--brand-border)', borderRadius: 999, padding: '1px 7px' }}>Dari PO</span>
                        ) : null}
                        {pendingQc && r.qtyTarget !== null ? (
                          <span style={{ fontSize: 10, fontWeight: 700, color: '#D97706', background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: 999, padding: '1px 7px' }}>Target: {fmtNum(r.qtyTarget)}</span>
                        ) : null}
                      </div>
                    </td>
                    <td style={td}>{r.supplier || '-'}</td>
                    <td style={td}>{r.kodeBarang}</td>
                    <td style={{ ...td, whiteSpace: 'normal' }}>{r.namaBarang || '-'}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{pendingQc && r.qtyTarget !== null ? fmtNum(r.qtyTarget) : '-'}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(r.qtyLolosQc)}</td>
                    <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(r.qtyReject)}</td>
                    <td style={td}><QcStatusPill status={r.statusQc} /></td>
                    <td style={td}>{r.pic || '-'}</td>
                    <td style={td}>
                      {!viewer && (
                        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                          <button type="button" className="wms-btn" style={{ minHeight: 30, padding: '5px 8px', fontSize: 11 }} onClick={() => openQc(r)} disabled={busy}>
                            Terima &amp; QC
                          </button>
                          {pendingQc && (
                            <button type="button" className="wms-btn" style={{ minHeight: 30, padding: '5px 8px', fontSize: 11, borderColor: '#86EFAC', color: 'var(--success)', background: '#F0FDF4' }} onClick={() => setQuick({ mode: 'putaway', row: r })} disabled={busy}>
                              Selesai Putaway
                            </button>
                          )}
                          {String(r.statusQc || '').toUpperCase() !== 'REJECTED' && (
                            <button type="button" className="wms-btn" style={{ minHeight: 30, padding: '5px 8px', fontSize: 11, borderColor: '#FECACA', color: 'var(--danger)', background: '#FEF2F2' }} onClick={() => setQuick({ mode: 'karantina', row: r })} disabled={busy}>
                              Karantina
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <TablePagination total={rows.length} page={page} pageSize={10} onPageChange={setPage} />
      </div>

      <DialogModal
        open={open}
        title="Input Inbound & QC"
        description="Catat penerimaan barang masuk dan hasil QC ke gudang."
        onClose={() => { if (!busy) setOpen(false); }}
        confirmLabel="Simpan Inbound"
        cancelLabel="Batal"
        onConfirm={() => { const formEl = document.getElementById('inbound-form') as HTMLFormElement | null; formEl?.requestSubmit(); }}
        busy={busy}
      >
        <form id="inbound-form" onSubmit={handleSubmit} style={formGrid}>
          <Field label="No Dokumen"><input style={inputStyle} value={form.noDokumen} onChange={(e) => setForm({ ...form, noDokumen: e.target.value })} required /></Field>
          <Field label="Tanggal"><input style={inputStyle} type="date" value={form.tanggal} onChange={(e) => setForm({ ...form, tanggal: e.target.value })} /></Field>
          <Field label="Supplier"><input style={inputStyle} value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} /></Field>
          <Field label="Kode Barang">
            <SearchableSelect
              value={form.kodeBarang}
              onChange={(v) => setForm((prev) => ({ ...prev, kodeBarang: v }))}
              onSelectOption={(opt) => {
                const found = stockOptions.find((s) => s.kodeBarang === opt?.value);
                setForm((prev) => ({ ...prev, kodeBarang: opt?.value ?? prev.kodeBarang, namaBarang: found?.namaBarang ?? prev.namaBarang }));
              }}
              options={skuOptions}
              placeholder="Cari kode / nama barang..."
              required
            />
          </Field>
          <Field label="Qty Diterima"><input style={inputStyle} type="number" step="any" value={form.qtyDiterima} onChange={(e) => setForm({ ...form, qtyDiterima: e.target.value })} required /></Field>
          <Field label="Qty Lolos QC"><input style={inputStyle} type="number" step="any" value={form.qtyLolosQc} onChange={(e) => setForm({ ...form, qtyLolosQc: e.target.value })} required /></Field>
          <Field label="Qty Reject"><input style={inputStyle} type="number" step="any" value={form.qtyReject} onChange={(e) => setForm({ ...form, qtyReject: e.target.value })} /></Field>
          <Field label="Status QC">
            <select style={inputStyle} value={form.statusQc} onChange={(e) => setForm({ ...form, statusQc: e.target.value })}>
              <option value="PASSED">PASSED</option><option value="PARTIAL">PARTIAL</option><option value="REJECTED">REJECTED</option>
            </select>
          </Field>
        </form>
      </DialogModal>

      <DialogModal
        open={!!qcRow}
        title="Terima & QC Inbound"
        description={qcRow ? `${qcRow.noDokumen} — ${qcRow.kodeBarang}` : undefined}
        onClose={() => { if (!busy) { setQcRow(null); setQcForm(null); } }}
        confirmLabel="Simpan QC"
        cancelLabel="Batal"
        onConfirm={() => { const formEl = document.getElementById('inbound-qc-form') as HTMLFormElement | null; formEl?.requestSubmit(); }}
        busy={busy}
        maxWidth={760}
      >
        {qcRow && qcForm && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
              <Info label="No Dokumen PO" value={qcRow.noDokumen} />
              <Info label="Supplier" value={qcRow.supplier || '-'} />
              <Info label="SKU" value={qcRow.kodeBarang} />
              <Info label="Nama Barang" value={qcRow.namaBarang || '-'} />
              <Info label="Target Qty Order" value={qcRow.qtyTarget === null ? '-' : `${fmtNum(qcRow.qtyTarget)} unit`} />
              <Info label="Harga Satuan (Rp)" value={fmtRupiah(qcRow.hargaSatuan)} />
            </div>

            <form id="inbound-qc-form" onSubmit={handleQcSubmit} style={formGrid}>
              <Field label="Tanggal Terima"><input style={inputStyle} type="date" value={qcForm.tanggal} onChange={(e) => setQcForm({ ...qcForm, tanggal: e.target.value })} /></Field>
              <Field label="Qty Diterima"><input style={inputStyle} type="number" step="any" min={0} value={qcForm.qtyDiterima} onChange={(e) => setQcForm({ ...qcForm, qtyDiterima: e.target.value })} required /></Field>
              <Field label="Qty Lolos QC"><input style={inputStyle} type="number" step="any" min={0} value={qcForm.qtyLolosQc} onChange={(e) => setQcForm({ ...qcForm, qtyLolosQc: e.target.value })} required /></Field>
              <Field label="Qty Reject"><input style={inputStyle} type="number" step="any" min={0} value={qcForm.qtyReject} onChange={(e) => setQcForm({ ...qcForm, qtyReject: e.target.value })} /></Field>
              <Field label="Status QC">
                <select style={inputStyle} value={qcForm.statusQc} onChange={(e) => setQcForm({ ...qcForm, statusQc: e.target.value })}>
                  <option value="PASSED">PASSED</option>
                  <option value="PARTIAL">PARTIAL</option>
                  <option value="REJECTED">REJECTED</option>
                  <option value="PENDING_QC">PENDING_QC</option>
                </select>
              </Field>
              <Field label="PIC"><input style={inputStyle} value={qcForm.pic} onChange={(e) => setQcForm({ ...qcForm, pic: e.target.value })} placeholder="Nama pemeriksa" /></Field>
              <div style={{ gridColumn: '1 / -1' }}>
                <Field label="Catatan"><textarea style={{ ...inputStyle, minHeight: 70, height: 'auto', resize: 'vertical' }} value={qcForm.catatan} onChange={(e) => setQcForm({ ...qcForm, catatan: e.target.value })} placeholder="Catatan hasil penerimaan / QC (opsional)" /></Field>
              </div>
            </form>
            <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
              Stok hanya bertambah jika Status QC <b>PASSED</b> (atau RECEIVED/PUTAWAY_COMPLETED). Status <b>PENDING_QC</b> menyimpan penerimaan tanpa menambah stok.
            </div>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={!!quick}
        title={quick?.mode === 'putaway' ? 'Selesai Putaway' : 'Pindahkan ke Karantina'}
        description={quick ? `${quick.row.noDokumen} — ${quick.row.kodeBarang} ${quick.row.namaBarang ? `(${quick.row.namaBarang})` : ''}` : undefined}
        onClose={() => { if (!busy) setQuick(null); }}
        confirmLabel={quick?.mode === 'putaway' ? 'Konfirmasi Selesai Putaway' : 'Konfirmasi Karantina'}
        cancelLabel="Batal"
        onConfirm={() => void submitQuickAction()}
        busy={busy}
      >
        {quick && (
          <div style={{ display: 'grid', gap: 10, fontSize: 13, color: 'var(--text-muted)' }}>
            <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
              {quick.mode === 'putaway'
                ? 'Status akan diubah menjadi PASSED. Qty lolos QC akan memakai nilai lolos QC yang ada (atau qty diterima/target bila kosong).'
                : 'Status akan diubah menjadi REJECTED dan qty reject akan diset ke qty diterima/target.'}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 8 }}>
              <Info label="Qty Diterima" value={fmtNum(Number(quick.row.qtyDiterima) || Number(quick.row.qtyTarget ?? 0))} />
              <Info label="Qty Lolos QC Saat Ini" value={fmtNum(Number(quick.row.qtyLolosQc || 0))} />
              <Info label="Qty Reject Saat Ini" value={fmtNum(Number(quick.row.qtyReject || 0))} />
            </div>
          </div>
        )}
      </DialogModal>

      <ImportModal
        open={importOpen}
        title="Import Penerimaan Barang"
        description="Upload CSV/XLSX penerimaan barang. Semua baris dibuat dengan status PENDING_QC (belum menambah stok)."
        templateName="template_import_inbound"
        templateHeaders={['tanggal_terima', 'no_po', 'supplier', 'kode_barang', 'qty_terima', 'catatan']}
        templateRows={[[todayWitaIso(), 'PO-001', 'Supplier A', 'SKU-001', 10, 'Contoh']]}
        onClose={() => setImportOpen(false)}
        onImport={onImport}
      />
    </section>
  );
}

function Info({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div style={{ padding: '10px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)' }}>
      <div style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 13, color: 'var(--text-main)', fontWeight: 700, whiteSpace: 'pre-wrap' }}>{value}</div>
    </div>
  );
}

const filterLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 };

export type { InboundForm };
