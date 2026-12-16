'use client';

import { useMemo, useState } from 'react';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import type { OpnameItem, StockItem, WarehouseEntity, WorkspaceUser } from './types';
import { Field, StatusPill, buttonGhost, buttonPrimary, formGrid, h3, inputStyle, panel, smallBtn, tableStyle, td, th, thisMonthWita, todayWitaIso } from './shared';

type OpnameForm = { periode: string; tanggalSo: string; kodeBarang: string; stokSistem: string; stokFisik: string; alasanSelisih: string };

export default function OpnameTab({
  entity, color, busy, rows, periode, onPeriodeChange, onSearch, postJson, pushToast, setBusy, onReload, user, stockOptions,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  rows: OpnameItem[];
  periode: string;
  onPeriodeChange: (v: string) => void;
  onSearch: () => void;
  postJson: (url: string, method: string, body: any) => Promise<any>;
  pushToast: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  setBusy: (v: boolean) => void;
  onReload: () => Promise<void>;
  user: WorkspaceUser;
  stockOptions: StockItem[];
}) {
  const [form, setForm] = useState<OpnameForm>({ periode: periode || thisMonthWita(), tanggalSo: todayWitaIso(), kodeBarang: '', stokSistem: '', stokFisik: '', alasanSelisih: '' });
  const [opnameModal, setOpnameModal] = useState<{ row: OpnameItem; alasanSelisih: string } | null>(null);
  const apiBase = `/api/warehouse/${entity.toLowerCase()}/opname`;

  const skuOptions = useMemo<SearchableOption[]>(() => {
    return stockOptions.map((s) => ({
      value: s.kodeBarang,
      label: `${s.kodeBarang} — ${s.namaBarang}`,
      subLabel: `Stok Sistem Saat Ini: ${s.saldo} ${s.satuan || 'Pcs'}`,
      keywords: `${s.namaBarang} ${s.kodeBarang}`,
    }));
  }, [stockOptions]);

  const selectedStock = stockOptions.find((s) => s.kodeBarang === form.kodeBarang) || null;

  // Keep form.periode in sync when shell periode changes (user changes filter then wants same default)
  // but don't overwrite if user is editing; simple approach: when periode prop changes, update form default only if it was equal to previous? Easier: use periode for display and set on submit.

  async function submitOpname(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await postJson(apiBase, 'POST', {
        ...form,
        periode: form.periode || periode,
        stokSistem: Number(form.stokSistem),
        stokFisik: Number(form.stokFisik),
      });
      pushToast('success', 'Stock opname berhasil disimpan (OPEN).');
      setForm({ periode: periode, tanggalSo: todayWitaIso(), kodeBarang: '', stokSistem: '', stokFisik: '', alasanSelisih: '' });
      await onReload();
    } catch (err: any) {
      pushToast('error', err.message || 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  function approveOpname(row: OpnameItem) {
    if (user.role !== 'SPV') { pushToast('error', 'Hanya SPV yang dapat approve opname.'); return; }
    setOpnameModal({ row, alasanSelisih: row.alasanSelisih || '' });
  }

  async function submitApproveOpname() {
    if (!opnameModal) return;
    const alasan = opnameModal.alasanSelisih.trim();
    if (!alasan) {
      pushToast('error', 'Alasan/catatan selisih wajib diisi sebelum approve.');
      return;
    }
    setBusy(true);
    try {
      await postJson(apiBase, 'PATCH', { id: opnameModal.row.id, statusRekonsiliasi: 'APPROVED', alasanSelisih: alasan });
      pushToast('success', `Opname #${opnameModal.row.id} disetujui.`);
      setOpnameModal(null);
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
        <h3 style={h3}>Input Hasil Hitung Fisik</h3>
        <form onSubmit={submitOpname} style={formGrid}>
          <Field label="Periode (YYYY-MM)"><input style={inputStyle} value={form.periode} onChange={(e) => setForm({ ...form, periode: e.target.value })} placeholder="2026-03" required /></Field>
          <Field label="Tanggal SO"><input style={inputStyle} type="date" value={form.tanggalSo} onChange={(e) => setForm({ ...form, tanggalSo: e.target.value })} /></Field>
          <Field label="Kode Barang">
            <SearchableSelect
              value={form.kodeBarang}
              onChange={(v) => setForm((prev) => ({ ...prev, kodeBarang: v }))}
              onSelectOption={(opt) => {
                const found = stockOptions.find((s) => s.kodeBarang === opt?.value);
                setForm((prev) => ({
                  ...prev,
                  kodeBarang: opt?.value ?? prev.kodeBarang,
                  stokSistem: found ? String(found.saldo) : prev.stokSistem,
                }));
              }}
              options={skuOptions}
              placeholder="Cari kode / nama barang..."
              required
            />
          </Field>
          <Field label="Stok Sistem">
            <input style={inputStyle} type="number" step="any" value={form.stokSistem} onChange={(e) => setForm({ ...form, stokSistem: e.target.value })} required />
          </Field>
          <Field label="Stok Fisik"><input style={inputStyle} type="number" step="any" value={form.stokFisik} onChange={(e) => setForm({ ...form, stokFisik: e.target.value })} required /></Field>
          <Field label="Alasan Selisih (opsional)"><input style={inputStyle} value={form.alasanSelisih} onChange={(e) => setForm({ ...form, alasanSelisih: e.target.value })} /></Field>
          <div style={{ alignSelf: 'end' }}><button type="submit" style={buttonPrimary(color)} disabled={busy}>Simpan Opname</button></div>
        </form>
        {selectedStock && (
          <p style={{ margin: '8px 0 0', fontSize: 12, color: '#475569' }}>
            Stok sistem saat ini untuk <strong>{selectedStock.kodeBarang}</strong>: <strong>{selectedStock.saldo} {selectedStock.satuan || 'Pcs'}</strong>
            {selectedStock.status === 'MENIPIS' ? ' (Menipis)' : selectedStock.status === 'HABIS' ? ' (Habis)' : ''}
          </p>
        )}
      </div>

      <div style={{ ...panel, marginTop: 12 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
          <h3 style={{ ...h3, margin: 0, flex: 1 }}>Daftar Stock Opname</h3>
          <input style={{ ...inputStyle, maxWidth: 160 }} value={periode} onChange={(e) => onPeriodeChange(e.target.value)} placeholder="YYYY-MM" />
          <button style={buttonGhost} onClick={onSearch} disabled={busy}>Muat</button>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table style={tableStyle}>
            <thead><tr><th style={th}>Periode</th><th style={th}>Tanggal</th><th style={th}>Kode</th><th style={th}>Nama</th><th style={th}>Sistem</th><th style={th}>Fisik</th><th style={th}>Selisih</th><th style={th}>Status</th><th style={th}>Aksi</th></tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td style={td} colSpan={9}><span style={{ color: '#6b7280' }}>Belum ada data opname.</span></td></tr> :
                rows.map((r) => (
                  <tr key={r.id}>
                    <td style={td}>{r.periode}</td><td style={td}>{r.tanggalSo}</td><td style={td}>{r.kodeBarang}</td><td style={td}>{r.namaBarang || '-'}</td>
                    <td style={td}>{r.stokSistem}</td><td style={td}>{r.stokFisik}</td>
                    <td style={{ ...td, fontWeight: 700, color: r.selisih < 0 ? '#B91C1C' : r.selisih > 0 ? '#047857' : '#111827' }}>{r.selisih}</td>
                    <td style={td}><StatusPill status={r.statusRekonsiliasi} /></td>
                    <td style={td}>{r.statusRekonsiliasi === 'OPEN' ? <button style={smallBtn(color)} onClick={() => void approveOpname(r)} disabled={busy || user.role !== 'SPV'}>Approve (SPV)</button> : <span style={{ color: '#6b7280' }}>-</span>}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <p style={{ margin: '8px 0 0', fontSize: 12, color: '#6b7280' }}>Hanya role SPV yang dapat approve rekonsiliasi (OPEN → APPROVED) dengan alasan selisih.</p>
      </div>

      <DialogModal
        open={!!opnameModal}
        title="Approve Rekonsiliasi Opname"
        description={opnameModal ? `Opname #${opnameModal.row.id} (${opnameModal.row.kodeBarang}) akan disetujui (OPEN → APPROVED).` : undefined}
        confirmLabel="Setujui Opname"
        onClose={() => !busy && setOpnameModal(null)}
        onConfirm={() => void submitApproveOpname()}
        busy={busy}
        confirmDisabled={!opnameModal?.alasanSelisih.trim()}
      >
        {opnameModal && (
          <div style={{ display: 'grid', gap: 12 }}>
            <label className="wms-field-label">
              Alasan / Catatan Selisih <span style={{ color: '#dc2626' }}>*</span>
              <textarea
                className="wms-input"
                style={{ minHeight: 90, resize: 'vertical' }}
                value={opnameModal.alasanSelisih}
                onChange={(e) => setOpnameModal({ ...opnameModal, alasanSelisih: e.target.value })}
                placeholder="Contoh: selisih karena barang rusak saat handling / salah hitung / retur supplier"
                required
              />
              <span className="wms-field-hint">Wajib diisi sebelum approve.</span>
            </label>
          </div>
        )}
      </DialogModal>
    </section>
  );
}
