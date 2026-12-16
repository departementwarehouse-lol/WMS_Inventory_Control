'use client';

import { useState } from 'react';
import DialogModal from '@/components/ui/DialogModal';
import type { OutboundItem, WarehouseEntity } from './types';
import { Field, StatusPill, buttonGhost, buttonPrimary, controlLabel, formGrid, h3, inputStyle, panel, smallBtn, tableStyle, td, th } from './shared';

type OutboundForm = { noDo: string; tanggalOrder: string; kodeOutlet: string; kodeBarang: string; qty: string; ekspedisi: string; catatan: string };
const emptyForm: OutboundForm = { noDo: '', tanggalOrder: '', kodeOutlet: '', kodeBarang: '', qty: '', ekspedisi: '', catatan: '' };

export default function OutboundTab({
  entity, color, busy, rows, query, statusFilter, onQueryChange, onStatusChange, onSearch,
  postJson, pushToast, setBusy, onReload,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  rows: OutboundItem[];
  query: string;
  statusFilter: string;
  onQueryChange: (v: string) => void;
  onStatusChange: (v: string) => void;
  onSearch: () => void;
  postJson: (url: string, method: string, body: any) => Promise<any>;
  pushToast: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  setBusy: (v: boolean) => void;
  onReload: () => Promise<void>;
}) {
  const [form, setForm] = useState<OutboundForm>(emptyForm);
  const [dispatchModal, setDispatchModal] = useState<{ row: OutboundItem; noResi: string; tanggalDispatch: string } | null>(null);
  const [deliverModal, setDeliverModal] = useState<{ row: OutboundItem; tglAktualTiba: string } | null>(null);

  const apiBase = `/api/warehouse/${entity.toLowerCase()}/outbound`;

  async function submitOutbound(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await postJson(apiBase, 'POST', { ...form, qty: Number(form.qty) });
      pushToast('success', 'DO baru berhasil dibuat (DRAFT).');
      setForm(emptyForm);
      await onReload();
    } catch (err: any) {
      pushToast('error', err.message || 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  async function advanceOutbound(row: OutboundItem) {
    const nextMap: Record<string, string> = { DRAFT: 'PICKED', PICKED: 'DISPATCHED', DISPATCHED: 'DELIVERED' };
    const next = nextMap[row.status];
    if (!next) return;

    if (next === 'DISPATCHED') {
      setDispatchModal({ row, noResi: row.noResi || '', tanggalDispatch: '' });
      return;
    }
    if (next === 'DELIVERED') {
      setDeliverModal({ row, tglAktualTiba: '' });
      return;
    }

    // DRAFT -> PICKED
    setBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { noDo: row.noDo, status: next });
      pushToast('success', `DO ${row.noDo} diperbarui ke ${next}.`);
      await onReload();
    } catch (err: any) {
      pushToast('error', err.message || 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  async function submitDispatchModal() {
    if (!dispatchModal) return;
    setBusy(true);
    try {
      await postJson(apiBase, 'PATCH', {
        noDo: dispatchModal.row.noDo,
        status: 'DISPATCHED',
        noResi: dispatchModal.noResi.trim() || undefined,
        tanggalDispatch: dispatchModal.tanggalDispatch || undefined,
      });
      pushToast('success', `DO ${dispatchModal.row.noDo} diperbarui ke DISPATCHED.`);
      setDispatchModal(null);
      await onReload();
    } catch (err: any) {
      pushToast('error', err.message || 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  async function submitDeliverModal() {
    if (!deliverModal) return;
    setBusy(true);
    try {
      await postJson(apiBase, 'PATCH', {
        noDo: deliverModal.row.noDo,
        status: 'DELIVERED',
        tglAktualTiba: deliverModal.tglAktualTiba || undefined,
      });
      pushToast('success', `DO ${deliverModal.row.noDo} diperbarui ke DELIVERED.`);
      setDeliverModal(null);
      await onReload();
    } catch (err: any) {
      pushToast('error', err.message || 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section style={{ marginTop: 14 }}>
      <div style={panel}>
        <h3 style={h3}>Buat DO Baru (Draft)</h3>
        <form onSubmit={submitOutbound} style={formGrid}>
          <Field label="No. DO"><input style={inputStyle} value={form.noDo} onChange={(e) => setForm({ ...form, noDo: e.target.value })} required /></Field>
          <Field label="Tanggal Order"><input style={inputStyle} type="date" value={form.tanggalOrder} onChange={(e) => setForm({ ...form, tanggalOrder: e.target.value })} /></Field>
          <Field label="Kode Outlet"><input style={inputStyle} value={form.kodeOutlet} onChange={(e) => setForm({ ...form, kodeOutlet: e.target.value })} required placeholder="Kode outlet (DB_MASTER)" /></Field>
          <Field label="Kode Barang"><input style={inputStyle} value={form.kodeBarang} onChange={(e) => setForm({ ...form, kodeBarang: e.target.value })} required /></Field>
          <Field label="Qty"><input style={inputStyle} type="number" step="any" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} required /></Field>
          <Field label="Ekspedisi (opsional)"><input style={inputStyle} value={form.ekspedisi} onChange={(e) => setForm({ ...form, ekspedisi: e.target.value })} /></Field>
          <div style={{ alignSelf: 'end' }}><button type="submit" style={buttonPrimary(color)} disabled={busy}>Simpan DO</button></div>
        </form>
        <p style={{ margin: '8px 0 0', fontSize: 12, color: '#6b7280' }}>Stok divalidasi sebelum simpan. Nama outlet & lead time diambil otomatis dari DB_MASTER (jika tersedia).</p>
      </div>

      <div style={{ ...panel, marginTop: 12 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
          <h3 style={{ ...h3, margin: 0, flex: 1 }}>Daftar Outbound DO</h3>
          <select style={inputStyle} value={statusFilter} onChange={(e) => onStatusChange(e.target.value)}>
            <option value="">Semua Status</option>
            <option value="DRAFT">DRAFT</option><option value="PICKED">PICKED</option><option value="DISPATCHED">DISPATCHED</option><option value="DELIVERED">DELIVERED</option><option value="CANCELLED">CANCELLED</option>
          </select>
          <input style={{ ...inputStyle, maxWidth: 220 }} placeholder="Cari No DO / outlet..." value={query} onChange={(e) => onQueryChange(e.target.value)} />
          <button style={buttonGhost} onClick={onSearch} disabled={busy}>Cari</button>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={tableStyle}>
            <thead><tr><th style={th}>No DO</th><th style={th}>Tgl Order</th><th style={th}>Outlet</th><th style={th}>Kode Barang</th><th style={th}>Qty</th><th style={th}>Status</th><th style={th}>LT</th><th style={th}>Selisih</th><th style={th}>Aksi</th></tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td style={td} colSpan={9}><span style={{ color: '#6b7280' }}>Belum ada data outbound.</span></td></tr> :
                rows.map((r) => {
                  const nextMap: Record<string, string> = { DRAFT: 'Pick', PICKED: 'Dispatch', DISPATCHED: 'Deliver' };
                  const nextLabel = nextMap[r.status];
                  return (
                    <tr key={r.id}>
                      <td style={td}>{r.noDo}</td>
                      <td style={td}>{r.tanggalOrder}</td>
                      <td style={td}>{r.namaOutlet || r.kodeOutlet}</td>
                      <td style={td}>{r.kodeBarang}</td>
                      <td style={td}>{r.qty}</td>
                      <td style={td}><StatusPill status={r.status} /></td>
                      <td style={td}>{r.leadTimeHari ?? '-'}</td>
                      <td style={{ ...td, color: (r.selisihHari ?? 0) > 0 ? '#B91C1C' : '#111827' }}>{r.selisihHari ?? '-'}</td>
                      <td style={td}>
                        {nextLabel ? <button style={smallBtn(color)} onClick={() => void advanceOutbound(r)} disabled={busy}>{nextLabel}</button> : <span style={{ color: '#6b7280' }}>-</span>}
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      </div>

      <DialogModal
        open={!!dispatchModal}
        title="Dispatch DO"
        description={dispatchModal ? `Konfirmasi dispatch untuk ${dispatchModal.row.noDo}. Isi nomor resi (opsional) dan tanggal dispatch.` : undefined}
        confirmLabel="Simpan Dispatch"
        onClose={() => !busy && setDispatchModal(null)}
        onConfirm={() => void submitDispatchModal()}
        busy={busy}
      >
        {dispatchModal && (
          <div style={{ display: 'grid', gap: 12 }}>
            <label className="wms-field-label">
              Nomor Resi (opsional)
              <input className="wms-input" value={dispatchModal.noResi} onChange={(e) => setDispatchModal({ ...dispatchModal, noResi: e.target.value })} placeholder="Contoh: JNE123456789" />
            </label>
            <label className="wms-field-label">
              Tanggal Dispatch
              <input className="wms-input" type="date" value={dispatchModal.tanggalDispatch} onChange={(e) => setDispatchModal({ ...dispatchModal, tanggalDispatch: e.target.value })} />
              <span className="wms-field-hint">Kosongkan untuk memakai tanggal hari ini (WITA).</span>
            </label>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={!!deliverModal}
        title="Konfirmasi DO Delivered"
        description={deliverModal ? `Set status DELIVERED untuk ${deliverModal.row.noDo}.` : undefined}
        confirmLabel="Simpan Delivered"
        onClose={() => !busy && setDeliverModal(null)}
        onConfirm={() => void submitDeliverModal()}
        busy={busy}
      >
        {deliverModal && (
          <div style={{ display: 'grid', gap: 12 }}>
            <label className="wms-field-label">
              Tanggal Aktual Tiba
              <input className="wms-input" type="date" value={deliverModal.tglAktualTiba} onChange={(e) => setDeliverModal({ ...deliverModal, tglAktualTiba: e.target.value })} />
              <span className="wms-field-hint">Kosongkan untuk memakai tanggal hari ini (WITA). Selisih hari dihitung otomatis.</span>
            </label>
          </div>
        )}
      </DialogModal>
    </section>
  );
}
