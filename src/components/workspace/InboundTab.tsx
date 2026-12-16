'use client';

import { useEffect, useMemo, useState } from 'react';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import type { InboundItem, StockItem, WarehouseEntity } from './types';
import { Field, StatusPill, buttonGhost, buttonPrimary, formGrid, inputStyle, panel, tableStyle, td, th, todayWitaIso } from './shared';

type InboundForm = {
  noDokumen: string; tanggal: string; supplier: string; kodeBarang: string; namaBarang: string;
  qtyDiterima: string; qtyLolosQc: string; qtyReject: string; statusQc: string; catatan: string;
};

function makeEmptyForm(): InboundForm {
  return { noDokumen: '', tanggal: todayWitaIso(), supplier: '', kodeBarang: '', namaBarang: '', qtyDiterima: '', qtyLolosQc: '', qtyReject: '0', statusQc: 'PASSED', catatan: '' };
}

export default function InboundTab({
  color, busy, rows, query, onQueryChange, onSearch, onSubmit, stockOptions,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  rows: InboundItem[];
  query: string;
  onQueryChange: (v: string) => void;
  onSearch: () => void;
  onSubmit: (form: InboundForm) => Promise<boolean>;
  stockOptions: StockItem[];
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<InboundForm>(makeEmptyForm);
  const [page, setPage] = useState(1);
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

  return (
    <section style={{ marginTop: 14 }}>
      <div style={panel}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', flex: 1 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600, flex: 1, minWidth: 220, maxWidth: 360 }}>
              Pencarian
              <input style={inputStyle} placeholder="Cari dokumen / SKU..." value={query} onChange={(e) => onQueryChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSearch(); } }} />
            </label>
            <button style={buttonGhost} onClick={onSearch} disabled={busy} type="button">Cari</button>
          </div>
          <button style={buttonPrimary(color)} onClick={() => setOpen(true)} disabled={busy} type="button">+ Input Inbound</button>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={tableStyle}>
            <thead><tr><th style={th}>Tanggal</th><th style={th}>No Dokumen</th><th style={th}>Supplier</th><th style={th}>Kode</th><th style={th}>Nama</th><th style={th}>Lolos QC</th><th style={th}>Reject</th><th style={th}>Status</th><th style={th}>PIC</th></tr></thead>
            <tbody>
              {paginate(rows, page, 10).length === 0 ? <tr><td style={td} colSpan={9}><span style={{ color: '#6b7280' }}>Belum ada data inbound.</span></td></tr> :
                paginate(rows, page, 10).map((r) => (
                  <tr key={r.id}><td style={td}>{r.tanggal}</td><td style={td}>{r.noDokumen}</td><td style={td}>{r.supplier || '-'}</td><td style={td}>{r.kodeBarang}</td><td style={td}>{r.namaBarang || '-'}</td><td style={td}>{r.qtyLolosQc}</td><td style={td}>{r.qtyReject}</td><td style={td}><StatusPill status={r.statusQc} /></td><td style={td}>{r.pic || '-'}</td></tr>
                ))}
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
    </section>
  );
}

export type { InboundForm };
