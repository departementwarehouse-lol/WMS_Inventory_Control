'use client';

import { useCallback, useEffect, useState } from 'react';
import DialogModal from '@/components/ui/DialogModal';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import { buttonGhost, inputStyle, panel, tableStyle, td, th } from './shared';
import type { WarehouseEntity, WorkspaceUser } from './types';

type ToastTone = 'success' | 'error' | 'info' | 'warning';

type MasterRow = {
  id: number;
  kodeBarang: string;
  namaBarang: string;
  kategori: string | null;
  satuan: string;
  stokAwal: number;
  minStok: number;
  hppSatuan: number;
  aktif: boolean;
};

type FormState = {
  id?: number;
  kodeBarang: string;
  namaBarang: string;
  kategori: string;
  satuan: string;
  stokAwal: string;
  minStok: string;
  hppSatuan: string;
  aktif: boolean;
};

const emptyForm = (): FormState => ({
  kodeBarang: '',
  namaBarang: '',
  kategori: '',
  satuan: 'PCS',
  stokAwal: '0',
  minStok: '0',
  hppSatuan: '0',
  aktif: true,
});

function canManage(role: string) {
  return ['SPV', 'SUPERVISOR', 'HOD'].includes(String(role || '').toUpperCase());
}

function fmtNum(n: number) {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}

async function jsonFetch(url: string, init?: RequestInit) {
  const res = await fetch(url, { cache: 'no-store', ...init });
  const json = await res.json().catch(() => null);
  if (!res.ok || !json?.ok) {
    const err: any = new Error(json?.error || `Request gagal (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return json;
}

export default function MasterProdukPanel({
  entity,
  user,
  pushToast,
  onReloadStock,
}: {
  entity: WarehouseEntity;
  user: WorkspaceUser;
  pushToast: (tone: ToastTone, message: string) => void;
  onReloadStock: () => void;
}) {
  const apiBase = `/api/warehouse/${entity.toLowerCase()}/master-barang`;
  const manager = canManage(user.role);
  const [rows, setRows] = useState<MasterRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [editing, setEditing] = useState<MasterRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      qs.set('pageSize', '200');
      const json = await jsonFetch(`${apiBase}?${qs.toString()}`);
      setRows(Array.isArray(json.rows) ? json.rows : []);
      setPage(1);
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal memuat master produk.');
    } finally {
      setLoading(false);
    }
  }, [apiBase, q, pushToast]);

  useEffect(() => { void load(); }, [load]);

  const paged = paginate(rows, page, 20);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm());
    setModalOpen(true);
  }
  function openEdit(row: MasterRow) {
    setEditing(row);
    setForm({
      id: row.id,
      kodeBarang: row.kodeBarang,
      namaBarang: row.namaBarang,
      kategori: row.kategori || '',
      satuan: row.satuan || 'PCS',
      stokAwal: String(row.stokAwal ?? 0),
      minStok: String(row.minStok ?? 0),
      hppSatuan: String(row.hppSatuan ?? 0),
      aktif: Boolean(row.aktif),
    });
    setModalOpen(true);
  }

  async function save() {
    if (!manager) return;
    if (!form.kodeBarang.trim()) { pushToast('error', 'Kode barang wajib diisi.'); return; }
    if (!form.namaBarang.trim()) { pushToast('error', 'Nama produk wajib diisi.'); return; }
    const stokAwal = Number(form.stokAwal);
    const minStok = Number(form.minStok);
    const hppSatuan = Number(form.hppSatuan);
    if (!Number.isFinite(stokAwal) || stokAwal < 0) { pushToast('error', 'Stok awal harus angka >= 0.'); return; }
    if (!Number.isFinite(minStok) || minStok < 0) { pushToast('error', 'Min stok harus angka >= 0.'); return; }
    if (!Number.isFinite(hppSatuan) || hppSatuan < 0) { pushToast('error', 'HPP satuan harus angka >= 0.'); return; }
    setSaving(true);
    try {
      if (editing) {
        await jsonFetch(apiBase, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: editing.id,
            namaBarang: form.namaBarang.trim(),
            kategori: form.kategori.trim() || null,
            satuan: form.satuan.trim() || 'PCS',
            stokAwal,
            minStok,
            hppSatuan,
            aktif: form.aktif,
          }),
        });
        pushToast('success', `Produk ${editing.kodeBarang} diperbarui.`);
      } else {
        await jsonFetch(apiBase, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kodeBarang: form.kodeBarang.trim(),
            namaBarang: form.namaBarang.trim(),
            kategori: form.kategori.trim() || null,
            satuan: form.satuan.trim() || 'PCS',
            stokAwal,
            minStok,
            hppSatuan,
            aktif: form.aktif,
          }),
        });
        pushToast('success', `Produk ${form.kodeBarang.trim()} ditambahkan.`);
      }
      setModalOpen(false);
      setEditing(null);
      await load();
      onReloadStock();
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal menyimpan master produk.');
    } finally {
      setSaving(false);
    }
  }

  async function remove(row: MasterRow) {
    if (!manager) return;
    const ok = window.confirm(`Hapus produk ${row.kodeBarang}? (Hanya bisa jika belum pernah dipakai transaksi)`);
    if (!ok) return;
    try {
      await jsonFetch(`${apiBase}?id=${row.id}`, { method: 'DELETE' });
      pushToast('success', `Produk ${row.kodeBarang} dihapus.`);
      await load();
      onReloadStock();
    } catch (e: any) {
      pushToast('error', e?.message || 'Gagal menghapus produk.');
    }
  }

  return (
    <div style={{ ...panel, display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--text-main)' }}>Master Produk</div>
          <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 2 }}>Kelola data master barang ({entity}). {manager ? 'Anda bisa tambah/edit/hapus produk.' : 'Mode lihat saja.'}</div>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={{ display: 'grid', gap: 4, fontSize: 11, color: 'var(--text-subtle)', fontWeight: 700 }}>
            Cari Kode / Nama
            <input style={{ ...inputStyle, minWidth: 240 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Kode atau nama produk..." />
          </label>
          <button type="button" className="wms-btn" style={{ minHeight: 38, padding: '8px 12px' }} onClick={() => void load()} disabled={loading}>{loading ? 'Memuat...' : 'Refresh'}</button>
          {manager && <button type="button" className="wms-btn wms-btn-primary" style={{ minHeight: 38, padding: '8px 12px' }} onClick={openCreate}>+ Tambah Produk</button>}
        </div>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={tableStyle}>
          <thead>
            <tr>
              <th style={th}>Kode Barang</th>
              <th style={th}>Nama Produk</th>
              <th style={th}>Kategori</th>
              <th style={th}>Satuan</th>
              <th style={{ ...th, textAlign: 'right' }}>Stok Awal</th>
              <th style={{ ...th, textAlign: 'right' }}>Min Stok</th>
              <th style={th}>Status</th>
              {manager && <th style={th}>Aksi</th>}
            </tr>
          </thead>
          <tbody>
            {paged.length === 0 ? (
              <tr><td style={td} colSpan={manager ? 8 : 7}><span style={{ color: 'var(--text-subtle)' }}>{loading ? 'Memuat...' : 'Tidak ada data produk.'}</span></td></tr>
            ) : paged.map((r) => (
              <tr key={r.id}>
                <td style={td}>{r.kodeBarang}</td>
                <td style={{ ...td, whiteSpace: 'normal' }}>{r.namaBarang}</td>
                <td style={td}>{r.kategori || '-'}</td>
                <td style={td}>{r.satuan || '-'}</td>
                <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(r.stokAwal)}</td>
                <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(r.minStok)}</td>
                <td style={td}>
                  <span style={{ display: 'inline-block', padding: '3px 10px', borderRadius: 999, fontSize: 11, fontWeight: 800, color: r.aktif ? '#047857' : '#6B7280', background: r.aktif ? '#ECFDF5' : '#F3F4F6', border: `1px solid ${r.aktif ? '#A7F3D0' : '#E5E7EB'}` }}>
                    {r.aktif ? 'AKTIF' : 'NONAKTIF'}
                  </span>
                </td>
                {manager && (
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button type="button" className="wms-btn" style={{ minHeight: 30, padding: '4px 10px', fontSize: 11 }} onClick={() => openEdit(r)}>Edit</button>
                      <button type="button" className="wms-btn wms-btn-danger" style={{ minHeight: 30, padding: '4px 10px', fontSize: 11 }} onClick={() => void remove(r)}>Hapus</button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <TablePagination page={page} pageSize={20} total={rows.length} onPageChange={setPage} />

      <DialogModal
        open={modalOpen}
        title={editing ? `Edit Produk — ${editing.kodeBarang}` : 'Tambah Produk Baru'}
        description={editing ? 'Perbarui data master produk. Kode barang tidak dapat diubah.' : 'Isi data produk baru untuk master barang.'}
        onClose={() => !saving && setModalOpen(false)}
        onConfirm={() => void save()}
        confirmLabel={saving ? 'Menyimpan...' : 'Simpan'}
        cancelLabel="Batal"
        busy={saving}
        maxWidth={640}
      >
        <div style={{ display: 'grid', gap: 10 }}>
          <label style={labelStyle}>Kode Barang
            <input style={{ ...inputStyle, background: editing ? 'var(--surface-muted)' : undefined }} value={form.kodeBarang} onChange={(e) => setForm((p) => ({ ...p, kodeBarang: e.target.value }))} disabled={!!editing} placeholder="Contoh: SKU-001" />
          </label>
          <label style={labelStyle}>Nama Produk
            <input style={inputStyle} value={form.namaBarang} onChange={(e) => setForm((p) => ({ ...p, namaBarang: e.target.value }))} placeholder="Nama produk" />
          </label>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <label style={labelStyle}>Kategori
              <input style={inputStyle} value={form.kategori} onChange={(e) => setForm((p) => ({ ...p, kategori: e.target.value }))} placeholder="(opsional)" />
            </label>
            <label style={labelStyle}>Satuan
              <input style={inputStyle} value={form.satuan} onChange={(e) => setForm((p) => ({ ...p, satuan: e.target.value }))} placeholder="PCS" />
            </label>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 10 }}>
            <label style={labelStyle}>Stok Awal
              <input style={inputStyle} type="number" min={0} step="any" value={form.stokAwal} onChange={(e) => setForm((p) => ({ ...p, stokAwal: e.target.value }))} />
            </label>
            <label style={labelStyle}>Min Stok
              <input style={inputStyle} type="number" min={0} step="any" value={form.minStok} onChange={(e) => setForm((p) => ({ ...p, minStok: e.target.value }))} />
            </label>
            <label style={labelStyle}>HPP Satuan
              <input style={inputStyle} type="number" min={0} step="any" value={form.hppSatuan} onChange={(e) => setForm((p) => ({ ...p, hppSatuan: e.target.value }))} />
            </label>
          </div>
          <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={form.aktif} onChange={(e) => setForm((p) => ({ ...p, aktif: e.target.checked }))} />
            <span>Produk aktif</span>
          </label>
        </div>
      </DialogModal>
    </div>
  );
}

const labelStyle: React.CSSProperties = { display: 'grid', gap: 4, fontSize: 11, color: 'var(--text-subtle)', fontWeight: 700 };
