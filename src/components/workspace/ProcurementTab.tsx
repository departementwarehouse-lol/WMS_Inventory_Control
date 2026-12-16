'use client';

import { useEffect, useMemo, useState } from 'react';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import type { ProcurementItem, StockItem, WarehouseEntity } from './types';
import { Field, StatusPill, buttonGhost, buttonPrimary, formGrid, inputStyle, panel, smallBtn, tableStyle, td, th, todayWitaIso } from './shared';

type ProcForm = { noPoSupplier: string; tanggalPengajuan: string; supplier: string; kodeBarang: string; qtyOrder: string; estimasiTiba: string; catatan: string };
function makeEmptyForm(): ProcForm {
  return { noPoSupplier: '', tanggalPengajuan: todayWitaIso(), supplier: '', kodeBarang: '', qtyOrder: '', estimasiTiba: '', catatan: '' };
}

export default function ProcurementTab({
  entity, color, busy, rows, query, onQueryChange, onSearch, postJson, pushToast, setBusy, onReload, stockOptions,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  rows: ProcurementItem[];
  query: string;
  onQueryChange: (v: string) => void;
  onSearch: () => void;
  postJson: (url: string, method: string, body: any) => Promise<any>;
  pushToast: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  setBusy: (v: boolean) => void;
  onReload: () => Promise<void>;
  stockOptions: StockItem[];
}) {
  const [openCreate, setOpenCreate] = useState(false);
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [query, rows]);
  const [form, setForm] = useState<ProcForm>(makeEmptyForm());
  const [poModal, setPoModal] = useState<{ row: ProcurementItem; qtyTerealisasi: string; status: string } | null>(null);
  const apiBase = `/api/warehouse/${entity.toLowerCase()}/procurement`;

  const skuOptions = useMemo<SearchableOption[]>(() => {
    return stockOptions.map((s) => ({
      value: s.kodeBarang,
      label: `${s.kodeBarang} — ${s.namaBarang}`,
      subLabel: `Stok Saat Ini: ${s.saldo} ${s.satuan || 'Pcs'} · Min: ${s.minStok}`,
      keywords: `${s.namaBarang} ${s.kodeBarang}`,
    }));
  }, [stockOptions]);

  async function submitProc(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await postJson(apiBase, 'POST', { ...form, qtyOrder: Number(form.qtyOrder) });
      pushToast('success', 'Pengajuan order berhasil dibuat.');
      setForm(makeEmptyForm());
      setOpenCreate(false);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setBusy(false); }
  }

  async function submitUpdateProc() {
    if (!poModal) return;
    const qty = Number(poModal.qtyTerealisasi);
    if (!Number.isFinite(qty) || qty < 0) { pushToast('error', 'Qty terealisasi tidak valid.'); return; }
    setBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { id: poModal.row.id, qtyTerealisasi: qty, ...(poModal.status.trim() ? { status: poModal.status.trim().toUpperCase() } : {}) });
      pushToast('success', `PO ${poModal.row.noPoSupplier} diperbarui.`);
      setPoModal(null);
      await onReload();
    } catch (err: any) { pushToast('error', err.message || 'Terjadi kesalahan.'); }
    finally { setBusy(false); }
  }

  return (
    <section style={{ marginTop: 14 }}>
      <div style={panel}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', flex: 1 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600, flex: 1, minWidth: 220, maxWidth: 360 }}>
              Pencarian
              <input style={inputStyle} placeholder="Cari PO / supplier / SKU..." value={query} onChange={(e) => onQueryChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSearch(); } }} />
            </label>
            <button style={buttonGhost} onClick={onSearch} disabled={busy} type="button">Cari</button>
          </div>
          <button style={buttonPrimary(color)} onClick={() => setOpenCreate(true)} disabled={busy} type="button">+ Ajukan PO</button>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={tableStyle}>
            <thead><tr><th style={th}>No PO</th><th style={th}>Tanggal</th><th style={th}>Supplier</th><th style={th}>Kode</th><th style={th}>Nama</th><th style={th}>Order</th><th style={th}>Realisasi</th><th style={th}>ETA</th><th style={th}>Status</th><th style={th}>Aksi</th></tr></thead>
            <tbody>
              {paginate(rows, page, 10).length === 0 ? <tr><td style={td} colSpan={10}><span style={{ color: '#6b7280' }}>Belum ada pengajuan order.</span></td></tr> :
                paginate(rows, page, 10).map((r) => (
                  <tr key={r.id}>
                    <td style={td}>{r.noPoSupplier}</td><td style={td}>{r.tanggalPengajuan}</td><td style={td}>{r.supplier || '-'}</td><td style={td}>{r.kodeBarang}</td><td style={td}>{r.namaBarang || '-'}</td>
                    <td style={td}>{r.qtyOrder}</td><td style={td}>{r.qtyTerealisasi}</td><td style={td}>{r.estimasiTiba || '-'}</td>
                    <td style={td}><StatusPill status={r.status} /></td>
                    <td style={td}><button style={smallBtn(color)} onClick={() => setPoModal({ row: r, qtyTerealisasi: String(r.qtyTerealisasi ?? 0), status: r.status || 'ON_PROGRESS' })} disabled={busy} type="button">Update</button></td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <TablePagination total={rows.length} page={page} pageSize={10} onPageChange={setPage} />
      </div>

      <DialogModal open={openCreate} title="Ajukan PO Supplier" description="Buat pengajuan order/pembelian ke supplier." onClose={() => { if (!busy) setOpenCreate(false); }} confirmLabel="Simpan PO" cancelLabel="Batal" onConfirm={() => { const formEl = document.getElementById('proc-form') as HTMLFormElement | null; formEl?.requestSubmit(); }} busy={busy}>
        <form id="proc-form" onSubmit={submitProc} style={formGrid}>
          <Field label="No PO Supplier"><input style={inputStyle} value={form.noPoSupplier} onChange={(e) => setForm({ ...form, noPoSupplier: e.target.value })} required /></Field>
          <Field label="Tanggal Pengajuan"><input style={inputStyle} type="date" value={form.tanggalPengajuan} onChange={(e) => setForm({ ...form, tanggalPengajuan: e.target.value })} /></Field>
          <Field label="Supplier"><input style={inputStyle} value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} /></Field>
          <Field label="Kode Barang"><SearchableSelect value={form.kodeBarang} onChange={(v) => setForm((prev) => ({ ...prev, kodeBarang: v }))} options={skuOptions} placeholder="Cari kode / nama barang..." required /></Field>
          <Field label="Qty Order"><input style={inputStyle} type="number" step="any" value={form.qtyOrder} onChange={(e) => setForm({ ...form, qtyOrder: e.target.value })} required /></Field>
          <Field label="Estimasi Tiba"><input style={inputStyle} type="date" value={form.estimasiTiba} onChange={(e) => setForm({ ...form, estimasiTiba: e.target.value })} /></Field>
        </form>
      </DialogModal>

      <DialogModal open={!!poModal} title="Update Realisasi PO" description={poModal ? `Perbarui realisasi untuk ${poModal.row.noPoSupplier} (Qty order: ${poModal.row.qtyOrder}).` : undefined} confirmLabel="Simpan Update" onClose={() => !busy && setPoModal(null)} onConfirm={() => void submitUpdateProc()} busy={busy}>
        {poModal && (
          <div style={{ display: 'grid', gap: 12 }}>
            <label className="wms-field-label">Qty Terealisasi<input className="wms-input" type="number" min={0} step="any" value={poModal.qtyTerealisasi} onChange={(e) => setPoModal({ ...poModal, qtyTerealisasi: e.target.value })} /></label>
            <label className="wms-field-label">Status PO
              <select className="wms-select" value={poModal.status} onChange={(e) => setPoModal({ ...poModal, status: e.target.value })}>
                <option value="ON_PROGRESS">ON_PROGRESS</option><option value="PARTIAL">PARTIAL</option><option value="COMPLETED">COMPLETED</option><option value="CANCELLED">CANCELLED</option>
              </select>
              <span className="wms-field-hint">Pilih status sesuai realisasi penerimaan.</span>
            </label>
          </div>
        )}
      </DialogModal>
    </section>
  );
}
