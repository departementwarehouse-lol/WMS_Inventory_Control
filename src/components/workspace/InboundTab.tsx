'use client';

import { useMemo, useState } from 'react';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import type { InboundItem, StockItem, WarehouseEntity } from './types';
import { Field, StatusPill, buttonGhost, buttonPrimary, formGrid, h3, inputStyle, panel, tableStyle, td, th, todayWitaIso } from './shared';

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
  const [form, setForm] = useState<InboundForm>(makeEmptyForm);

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
    if (ok) setForm(makeEmptyForm());
  }

  return (
    <section style={{ marginTop: 14 }}>
      <div style={panel}>
        <h3 style={h3}>Input Penerimaan (Inbound + QC)</h3>
        <form onSubmit={handleSubmit} style={formGrid}>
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
          <div style={{ alignSelf: 'end' }}><button type="submit" style={buttonPrimary(color)} disabled={busy}>Simpan Inbound</button></div>
        </form>
      </div>
      <div style={{ ...panel, marginTop: 12 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
          <h3 style={{ ...h3, margin: 0, flex: 1 }}>Riwayat Inbound</h3>
          <input style={{ ...inputStyle, maxWidth: 260 }} placeholder="Cari dokumen/SKU..." value={query} onChange={(e) => onQueryChange(e.target.value)} />
          <button style={buttonGhost} onClick={onSearch} disabled={busy}>Cari</button>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={tableStyle}>
            <thead><tr><th style={th}>Tanggal</th><th style={th}>No Dokumen</th><th style={th}>Supplier</th><th style={th}>Kode</th><th style={th}>Nama</th><th style={th}>Lolos QC</th><th style={th}>Reject</th><th style={th}>Status</th><th style={th}>PIC</th></tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td style={td} colSpan={9}><span style={{ color: '#6b7280' }}>Belum ada data inbound.</span></td></tr> :
                rows.map((r) => (
                  <tr key={r.id}><td style={td}>{r.tanggal}</td><td style={td}>{r.noDokumen}</td><td style={td}>{r.supplier || '-'}</td><td style={td}>{r.kodeBarang}</td><td style={td}>{r.namaBarang || '-'}</td><td style={td}>{r.qtyLolosQc}</td><td style={td}>{r.qtyReject}</td><td style={td}>{r.statusQc}</td><td style={td}>{r.pic || '-'}</td></tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

export type { InboundForm };
