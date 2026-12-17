'use client';

import { useEffect, useMemo, useState } from 'react';
import TablePagination, { paginate } from '@/components/ui/TablePagination';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import type { ProcurementItem, StockItem, WarehouseEntity, WorkspaceUser } from './types';
import { Field, StatusPill, buttonGhost, buttonPrimary, formGrid, inputStyle, kpiGrid, panel, tableStyle, td, th, todayWitaIso } from './shared';

type ProcForm = {
  noPoSupplier: string;
  tanggalPengajuan: string;
  perihal: string;
  supplier: string;
  kodeBarang: string;
  qtyOrder: string;
  hargaSatuan: string;
  estimasiTiba: string;
  catatan: string;
  jenisDokumen: 'TANPA_KESEPAKATAN' | 'DENGAN_KESEPAKATAN';
  pihakKeduaNama: string;
  pihakKeduaJabatan: string;
  dpNominal: string;
  lamaPengerjaanHari: string;
  dendaPerUnit: string;
  catatanKesepakatan: string;
};

function makeEmptyForm(): ProcForm {
  return {
    noPoSupplier: '',
    tanggalPengajuan: todayWitaIso(),
    perihal: '',
    supplier: '',
    kodeBarang: '',
    qtyOrder: '',
    hargaSatuan: '',
    estimasiTiba: '',
    catatan: '',
    jenisDokumen: 'TANPA_KESEPAKATAN',
    pihakKeduaNama: '',
    pihakKeduaJabatan: '',
    dpNominal: '',
    lamaPengerjaanHari: '',
    dendaPerUnit: '',
    catatanKesepakatan: '',
  };
}

function canManage(role: string) {
  return ['SPV', 'SUPERVISOR', 'HOD'].includes(String(role || '').toUpperCase());
}
function isViewer(role: string) {
  return String(role || '').toUpperCase() === 'VIEWER';
}
function fmtRupiah(n: number) {
  if (!Number.isFinite(n)) return 'Rp 0';
  return `Rp ${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
}
function fmtNum(n: number) {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}
function cleanPhone(v: string) {
  return v.replace(/[^0-9]/g, '');
}

const STATUS_OPTIONS = [
  { value: '', label: 'Semua Status' },
  { value: 'PENDING_APPROVAL', label: 'PENDING_APPROVAL' },
  { value: 'APPROVED', label: 'APPROVED' },
  { value: 'REJECTED', label: 'REJECTED' },
  { value: 'ON_PROGRESS', label: 'ON_PROGRESS' },
  { value: 'PARTIAL', label: 'PARTIAL' },
  { value: 'COMPLETED', label: 'COMPLETED' },
  { value: 'CANCELLED', label: 'CANCELLED' },
];

export default function ProcurementTab({
  entity, color, busy, rows, query, statusFilter, onQueryChange, onStatusChange, onSearch, postJson, pushToast, setBusy, onReload, stockOptions, user,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  rows: ProcurementItem[];
  query: string;
  statusFilter: string;
  onQueryChange: (v: string) => void;
  onStatusChange: (v: string) => void;
  onSearch: () => void;
  postJson: (url: string, method: string, body: any) => Promise<any>;
  pushToast: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  setBusy: (v: boolean) => void;
  onReload: () => Promise<void>;
  stockOptions: StockItem[];
  user: WorkspaceUser;
}) {
  const manager = canManage(user.role);
  const viewer = isViewer(user.role);
  const [openCreate, setOpenCreate] = useState(false);
  const [page, setPage] = useState(1);
  useEffect(() => { setPage(1); }, [query, statusFilter, rows]);
  const [form, setForm] = useState<ProcForm>(makeEmptyForm());
  const [detail, setDetail] = useState<ProcurementItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [detailActionBusy, setDetailActionBusy] = useState<'approve' | 'reject' | 'cancel' | null>(null);
  const [linkDriveInput, setLinkDriveInput] = useState('');
  const [waPhone, setWaPhone] = useState('');
  const [savingLink, setSavingLink] = useState(false);
  const apiBase = `/api/warehouse/${entity.toLowerCase()}/procurement`;

  const skuOptions = useMemo<SearchableOption[]>(() => {
    return stockOptions.map((s) => ({
      value: s.kodeBarang,
      label: `${s.kodeBarang} — ${s.namaBarang}`,
      subLabel: `Stok: ${s.saldo} ${s.satuan || 'Pcs'} · Min: ${s.minStok}`,
      keywords: `${s.namaBarang} ${s.kodeBarang}`,
    }));
  }, [stockOptions]);

  const totalNilaiPreview = useMemo(() => {
    const qty = Number(form.qtyOrder);
    const harga = Number(form.hargaSatuan);
    if (!Number.isFinite(qty) || !Number.isFinite(harga) || qty < 0 || harga < 0) return 0;
    return Math.round((qty * harga + Number.EPSILON) * 100) / 100;
  }, [form.qtyOrder, form.hargaSatuan]);
  const dpPreview = useMemo(() => {
    const dp = Number(form.dpNominal);
    return Number.isFinite(dp) && dp >= 0 ? dp : 0;
  }, [form.dpNominal]);
  const sisaPreview = Math.max(0, Math.round((totalNilaiPreview - dpPreview + Number.EPSILON) * 100) / 100);

  const kpis = useMemo(() => {
    const activeStatuses = new Set(['PENDING_APPROVAL', 'APPROVED', 'ON_PROGRESS', 'PARTIAL']);
    const active = rows.filter((r) => activeStatuses.has(String(r.status || '').toUpperCase())).length;
    const pending = rows.filter((r) => String(r.status || '').toUpperCase() === 'PENDING_APPROVAL').length;
    const done = rows.filter((r) => String(r.status || '').toUpperCase() === 'COMPLETED').length;
    const totalQty = rows.reduce((a, r) => a + (Number(r.qtyOrder) || 0), 0);
    const totalNilai = rows.filter((r) => String(r.status || '').toUpperCase() !== 'CANCELLED').reduce((a, r) => a + (Number(r.totalNilai) || 0), 0);
    return { active, pending, done, totalQty, totalNilai };
  }, [rows]);

  function openDetail(r: ProcurementItem) {
    setDetail(r);
    setRejectReason('');
    setLinkDriveInput(r.linkDrivePdf || '');
    setWaPhone('');
  }

  async function submitProc(e: React.FormEvent) {
    e.preventDefault();
    if (form.jenisDokumen === 'DENGAN_KESEPAKATAN' && !form.pihakKeduaNama.trim()) {
      pushToast('error', 'Nama pihak kedua wajib diisi untuk dokumen Dengan Kesepakatan.');
      return;
    }
    setBusy(true);
    try {
      await postJson(apiBase, 'POST', {
        noPoSupplier: form.noPoSupplier,
        tanggalPengajuan: form.tanggalPengajuan,
        perihal: form.perihal,
        supplier: form.supplier,
        kodeBarang: form.kodeBarang,
        qtyOrder: Number(form.qtyOrder),
        hargaSatuan: form.hargaSatuan === '' ? 0 : Number(form.hargaSatuan),
        estimasiTiba: form.estimasiTiba,
        catatan: form.catatan,
        jenisDokumen: form.jenisDokumen,
        pihakKeduaNama: form.pihakKeduaNama,
        pihakKeduaJabatan: form.pihakKeduaJabatan,
        dpNominal: form.dpNominal === '' ? 0 : Number(form.dpNominal),
        lamaPengerjaanHari: form.lamaPengerjaanHari === '' ? null : Number(form.lamaPengerjaanHari),
        dendaPerUnit: form.dendaPerUnit === '' ? 0 : Number(form.dendaPerUnit),
        catatanKesepakatan: form.catatanKesepakatan,
      });
      pushToast('success', 'Pengajuan order berhasil dibuat (menunggu approval).');
      setForm(makeEmptyForm());
      setOpenCreate(false);
      await onReload();
    } catch (err: any) {
      pushToast('error', err.message || 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
    }
  }

  async function runDetailAction(action: 'approve' | 'reject' | 'cancel') {
    if (!detail) return;
    if (action === 'reject' && !rejectReason.trim()) {
      pushToast('error', 'Alasan penolakan wajib diisi.');
      return;
    }
    setDetailActionBusy(action);
    setBusy(true);
    try {
      const body: any = { id: detail.id, action };
      if (action === 'reject') body.alasanTolak = rejectReason.trim();
      const res = await postJson(apiBase, 'PATCH', body);
      const label = action === 'approve' ? 'disetujui' : action === 'reject' ? 'ditolak' : 'dibatalkan';
      pushToast('success', `PO ${detail.noPoSupplier} berhasil ${label}.`);
      const updated = res?.row as ProcurementItem | undefined;
      if (updated) { setDetail(updated); setLinkDriveInput(updated.linkDrivePdf || ''); }
      if (action !== 'reject') setRejectReason('');
      await onReload();
    } catch (err: any) {
      pushToast('error', err.message || 'Terjadi kesalahan.');
    } finally {
      setBusy(false);
      setDetailActionBusy(null);
    }
  }

  async function saveDriveLink() {
    if (!detail) return;
    setSavingLink(true);
    try {
      const res = await postJson(apiBase, 'PATCH', { id: detail.id, action: 'update', linkDrivePdf: linkDriveInput.trim() });
      const updated = res?.row as ProcurementItem | undefined;
      if (updated) { setDetail(updated); setLinkDriveInput(updated.linkDrivePdf || ''); }
      pushToast('success', 'Link PDF Google Drive berhasil disimpan.');
      await onReload();
    } catch (err: any) {
      pushToast('error', err.message || 'Gagal menyimpan link.');
    } finally {
      setSavingLink(false);
    }
  }

  function openWhatsApp() {
    if (!detail) return;
    const companyName = entity === 'EPIC' ? 'CV. EPIC' : 'PT. GUDANG EDUKASI ANAK';
    const docType = detail.jenisDokumen === 'DENGAN_KESEPAKATAN' ? 'Surat Kesepakatan' : 'Pengajuan Order';
    const lines = [
      `Halo ${detail.supplier || detail.pihakKeduaNama || 'Bapak/Ibu'},`,
      '',
      `Berikut kami sampaikan ${docType} dari ${companyName}:`,
      `- No: ${detail.noPoSupplier}`,
      `- Perihal: ${detail.perihal || '-'}`,
      `- Tanggal: ${detail.tanggalPengajuan}`,
      `- Barang: ${detail.namaBarang || detail.kodeBarang}`,
      `- Qty: ${fmtNum(detail.qtyOrder)}`,
      `- Status: ${detail.status}`,
    ];
    if (detail.linkDrivePdf) {
      lines.push(`- Link PDF: ${detail.linkDrivePdf}`);
    } else {
      lines.push('- Link PDF: (menyusul / silakan lampirkan PDF)');
    }
    lines.push('', 'Mohon konfirmasi penerimaan dokumen ini. Terima kasih.');
    const text = encodeURIComponent(lines.join('\n'));
    const phone = cleanPhone(waPhone);
    const url = phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  const paged = paginate(rows, page, 10);

  return (
    <section style={{ marginTop: 14 }}>
      <div style={{ ...kpiGrid, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 12 }}>
        {[
          { label: 'Total PO Aktif', value: fmtNum(kpis.active), accent: color },
          { label: 'Menunggu Approval', value: fmtNum(kpis.pending), accent: '#C2410C' },
          { label: 'PO Selesai', value: fmtNum(kpis.done), accent: '#047857' },
          { label: 'Total Qty Dipesan', value: fmtNum(kpis.totalQty), accent: '#0f172a' },
          { label: 'Total Nilai PO', value: fmtRupiah(kpis.totalNilai), accent: '#047857' },
        ].map((k) => (
          <div key={k.label} style={{ ...panel, padding: '14px 16px', minWidth: 0 }}>
            <div style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>{k.label}</div>
            <div style={{ marginTop: 6, fontSize: 22, fontWeight: 800, color: k.accent, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{k.value}</div>
          </div>
        ))}
      </div>

      <div style={panel}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', flex: 1 }}>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600, flex: 1, minWidth: 220, maxWidth: 360 }}>
              Pencarian
              <input style={inputStyle} placeholder="Cari No PO / perihal / supplier / barang..." value={query} onChange={(e) => onQueryChange(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSearch(); } }} />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600 }}>
              Status
              <select style={{ ...inputStyle, width: 190 }} value={statusFilter} onChange={(e) => onStatusChange(e.target.value)}>
                {STATUS_OPTIONS.map((o) => <option key={o.value || 'ALL'} value={o.value}>{o.label}</option>)}
              </select>
            </label>
            <button style={buttonGhost} onClick={onSearch} disabled={busy} type="button">Cari</button>
          </div>
          {!viewer && <button style={buttonPrimary(color)} onClick={() => setOpenCreate(true)} disabled={busy} type="button">+ Ajukan PO</button>}
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={th}>Tanggal</th>
                <th style={th}>No PO</th>
                <th style={th}>Perihal</th>
                <th style={th}>Supplier/Vendor</th>
                <th style={th}>Status</th>
                <th style={th}>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {paged.length === 0 ? (
                <tr><td style={td} colSpan={6}><span style={{ color: '#6b7280' }}>Belum ada pengajuan order.</span></td></tr>
              ) : paged.map((r) => (
                <tr key={r.id}>
                  <td style={td}>{r.tanggalPengajuan}</td>
                  <td style={{ ...td, fontWeight: 600, color: '#0f172a' }}>{r.noPoSupplier}</td>
                  <td style={{ ...td, whiteSpace: 'normal', minWidth: 180 }}>{r.perihal || '-'}</td>
                  <td style={td}>{r.supplier || '-'}</td>
                  <td style={td}><StatusPill status={r.status} /></td>
                  <td style={td}>
                    <button type="button" className="wms-btn" style={{ minHeight: 32, padding: '6px 10px' }} onClick={() => openDetail(r)}>
                      Detail / Proses
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <TablePagination total={rows.length} page={page} pageSize={10} onPageChange={setPage} />
      </div>

      <DialogModal
        open={openCreate}
        title="Ajukan PO Supplier"
        description="Buat pengajuan order/pembelian ke supplier. Status awal: Menunggu Approval."
        onClose={() => { if (!busy) setOpenCreate(false); }}
        confirmLabel="Simpan PO"
        cancelLabel="Batal"
        onConfirm={() => { const formEl = document.getElementById('proc-form') as HTMLFormElement | null; formEl?.requestSubmit(); }}
        busy={busy}
        maxWidth={820}
      >
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
          <button type="button" onClick={() => setForm((p) => ({ ...p, jenisDokumen: 'TANPA_KESEPAKATAN' }))} style={{ padding: '9px 12px', borderRadius: 10, border: `1px solid ${form.jenisDokumen === 'TANPA_KESEPAKATAN' ? color : '#d1d5db'}`, background: form.jenisDokumen === 'TANPA_KESEPAKATAN' ? '#fff7ed' : '#fff', color: form.jenisDokumen === 'TANPA_KESEPAKATAN' ? color : '#475569', fontWeight: 700, cursor: 'pointer' }}>
            Tanpa Kesepakatan
          </button>
          <button type="button" onClick={() => setForm((p) => ({ ...p, jenisDokumen: 'DENGAN_KESEPAKATAN' }))} style={{ padding: '9px 12px', borderRadius: 10, border: `1px solid ${form.jenisDokumen === 'DENGAN_KESEPAKATAN' ? color : '#d1d5db'}`, background: form.jenisDokumen === 'DENGAN_KESEPAKATAN' ? '#fff7ed' : '#fff', color: form.jenisDokumen === 'DENGAN_KESEPAKATAN' ? color : '#475569', fontWeight: 700, cursor: 'pointer' }}>
            Dengan Kesepakatan
          </button>
          <span style={{ fontSize: 12, color: '#64748b', alignSelf: 'center' }}>
            {form.jenisDokumen === 'DENGAN_KESEPAKATAN' ? 'Surat kesepakatan kerja sama produksi/pengadaan.' : 'Pengajuan Order / PO standar.'}
          </span>
        </div>

        <form id="proc-form" onSubmit={submitProc} style={formGrid}>
          <Field label="No PO Supplier"><input style={inputStyle} value={form.noPoSupplier} onChange={(e) => setForm({ ...form, noPoSupplier: e.target.value })} required /></Field>
          <Field label="Tanggal Pengajuan"><input style={inputStyle} type="date" value={form.tanggalPengajuan} onChange={(e) => setForm({ ...form, tanggalPengajuan: e.target.value })} /></Field>
          <Field label="Perihal"><input style={inputStyle} value={form.perihal} onChange={(e) => setForm({ ...form, perihal: e.target.value })} placeholder="Contoh: Restock bahan kemasan" /></Field>
          <Field label="Supplier/Vendor"><input style={inputStyle} value={form.supplier} onChange={(e) => setForm({ ...form, supplier: e.target.value })} /></Field>
          <Field label="Kode Barang"><SearchableSelect value={form.kodeBarang} onChange={(v) => setForm((prev) => ({ ...prev, kodeBarang: v }))} options={skuOptions} placeholder="Cari kode / nama barang..." required /></Field>
          <Field label="Qty Order"><input style={inputStyle} type="number" step="any" min={0} value={form.qtyOrder} onChange={(e) => setForm({ ...form, qtyOrder: e.target.value })} required /></Field>
          <Field label="Harga Satuan (Rp)"><input style={inputStyle} type="number" step="any" min={0} value={form.hargaSatuan} onChange={(e) => setForm({ ...form, hargaSatuan: e.target.value })} placeholder="0" /></Field>
          <Field label="Estimasi Tiba"><input style={inputStyle} type="date" value={form.estimasiTiba} onChange={(e) => setForm({ ...form, estimasiTiba: e.target.value })} /></Field>
          <div style={{ gridColumn: '1 / -1' }}>
            <Field label="Catatan"><input style={inputStyle} value={form.catatan} onChange={(e) => setForm({ ...form, catatan: e.target.value })} placeholder="Catatan tambahan (opsional)" /></Field>
          </div>
        </form>

        <div style={{ marginTop: 12, padding: '10px 12px', border: '1px solid #eef2f7', borderRadius: 10, background: '#fcfcfd', display: 'grid', gap: 6 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>Total Nilai (Rp)</span>
            <span style={{ fontSize: 15, color: '#0f172a', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>{fmtRupiah(totalNilaiPreview)}</span>
          </div>
          {form.jenisDokumen === 'DENGAN_KESEPAKATAN' && (
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, color: '#64748b', fontWeight: 600 }}>Estimasi Sisa Pembayaran (Total - DP)</span>
              <span style={{ fontSize: 13, color: '#334155', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fmtRupiah(sisaPreview)}</span>
            </div>
          )}
        </div>

        {form.jenisDokumen === 'DENGAN_KESEPAKATAN' && (
          <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid #eef2f7' }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: '#0f172a', marginBottom: 10 }}>Detail Kesepakatan (Pihak Kedua)</div>
            <div style={formGrid}>
              <Field label="Nama Pihak Kedua (Vendor/Produsen)"><input style={inputStyle} value={form.pihakKeduaNama} onChange={(e) => setForm({ ...form, pihakKeduaNama: e.target.value })} placeholder="Nama perwakilan vendor" /></Field>
              <Field label="Jabatan Pihak Kedua"><input style={inputStyle} value={form.pihakKeduaJabatan} onChange={(e) => setForm({ ...form, pihakKeduaJabatan: e.target.value })} placeholder="Contoh: Owner / Manager" /></Field>
              <Field label="DP / Uang Muka (Rp)"><input style={inputStyle} type="number" step="any" min={0} value={form.dpNominal} onChange={(e) => setForm({ ...form, dpNominal: e.target.value })} placeholder="0" /></Field>
              <Field label="Jangka Waktu Pengerjaan (Hari)"><input style={inputStyle} type="number" step="1" min={0} value={form.lamaPengerjaanHari} onChange={(e) => setForm({ ...form, lamaPengerjaanHari: e.target.value })} placeholder="Contoh: 21" /></Field>
              <Field label="Potongan Denda Keterlambatan / Unit (Rp)"><input style={inputStyle} type="number" step="any" min={0} value={form.dendaPerUnit} onChange={(e) => setForm({ ...form, dendaPerUnit: e.target.value })} placeholder="Contoh: 5000" /></Field>
              <div style={{ gridColumn: '1 / -1' }}>
                <Field label="Klausul / Catatan Kesepakatan Tambahan"><textarea style={{ ...inputStyle, minHeight: 80, height: 'auto', resize: 'vertical' }} value={form.catatanKesepakatan} onChange={(e) => setForm({ ...form, catatanKesepakatan: e.target.value })} placeholder="Opsional" /></Field>
              </div>
            </div>
          </div>
        )}
      </DialogModal>

      <DialogModal
        open={!!detail}
        title="Detail Pengajuan Order"
        description={detail ? `${detail.noPoSupplier} — ${detail.perihal || 'Tanpa perihal'}` : undefined}
        cancelLabel="Tutup"
        onClose={() => { if (!busy && !detailActionBusy && !savingLink) { setDetail(null); setRejectReason(''); } }}
        maxWidth={860}
      >
        {detail && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
              <Info label="Tanggal" value={detail.tanggalPengajuan} />
              <Info label="No PO" value={detail.noPoSupplier} />
              <Info label="Supplier/Vendor" value={detail.supplier || '-'} />
              <Info label="Status" value={<StatusPill status={detail.status} />} />
              <Info label="Perihal" value={detail.perihal || '-'} />
              <Info label="Jenis Dokumen" value={detail.jenisDokumen === 'DENGAN_KESEPAKATAN' ? 'Dengan Kesepakatan' : 'Tanpa Kesepakatan'} />
              <Info label="Estimasi Tiba" value={detail.estimasiTiba || '-'} />
              <Info label="Approved By" value={detail.approvedBy || '-'} />
            </div>

            <div style={{ overflowX: 'auto', border: '1px solid #eef2f7', borderRadius: 12, background: '#fff' }}>
              <table style={{ ...tableStyle, minWidth: 620 }}>
                <thead>
                  <tr>
                    <th style={th}>SKU</th>
                    <th style={th}>Nama Barang</th>
                    <th style={{ ...th, textAlign: 'right' }}>Qty Order</th>
                    <th style={{ ...th, textAlign: 'right' }}>Harga Satuan</th>
                    <th style={{ ...th, textAlign: 'right' }}>Total Nilai</th>
                    <th style={{ ...th, textAlign: 'right' }}>Realisasi</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td style={{ ...td, fontWeight: 600 }}>{detail.kodeBarang}</td>
                    <td style={td}>{detail.namaBarang || '-'}</td>
                    <td style={numTd}>{fmtNum(detail.qtyOrder)}</td>
                    <td style={numTd}>{fmtRupiah(detail.hargaSatuan)}</td>
                    <td style={{ ...numTd, fontWeight: 700 }}>{fmtRupiah(detail.totalNilai)}</td>
                    <td style={numTd}>{fmtNum(detail.qtyTerealisasi)}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
              <Info label="Catatan" value={detail.catatan || '-'} />
              <Info label="Approved At" value={detail.approvedAt ? new Date(detail.approvedAt).toLocaleString('id-ID') : '-'} />
              <Info label="Alasan Tolak" value={detail.alasanTolak || '-'} accent={detail.alasanTolak ? '#b91c1c' : undefined} />
              {detail.jenisDokumen === 'DENGAN_KESEPAKATAN' && <Info label="Pihak Kedua" value={`${detail.pihakKeduaNama || '-'}${detail.pihakKeduaJabatan ? ` (${detail.pihakKeduaJabatan})` : ''}`} />}
              {detail.jenisDokumen === 'DENGAN_KESEPAKATAN' && <Info label="DP / Sisa" value={`${fmtRupiah(detail.dpNominal)} / ${fmtRupiah(Math.max(0, detail.totalNilai - detail.dpNominal))}`} />}
              {detail.jenisDokumen === 'DENGAN_KESEPAKATAN' && <Info label="Jangka Waktu / Denda" value={`${detail.lamaPengerjaanHari ?? '-'} hari · ${fmtRupiah(detail.dendaPerUnit)} / unit`} />}
            </div>

            <div style={{ borderTop: '1px solid #eef2f7', paddingTop: 12, display: 'grid', gap: 10 }}>
              <div style={{ fontSize: 12, color: '#64748b', fontWeight: 700 }}>Cetak PDF Resmi (Opsi A - Browser Print)</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="wms-btn" style={{ minHeight: 36, padding: '8px 12px' }} onClick={() => window.open(`/procurement/print/${entity.toLowerCase()}/${detail.id}?mode=lengkap`, '_blank', 'noopener,noreferrer')}>
                  PDF Lengkap
                </button>
                <button type="button" className="wms-btn" style={{ minHeight: 36, padding: '8px 12px' }} onClick={() => window.open(`/procurement/print/${entity.toLowerCase()}/${detail.id}?mode=tanpa-harga`, '_blank', 'noopener,noreferrer')}>
                  PDF Tanpa Harga
                </button>
              </div>
            </div>

            <div style={{ borderTop: '1px solid #eef2f7', paddingTop: 12, display: 'grid', gap: 10 }}>
              <div style={{ fontSize: 12, color: '#64748b', fontWeight: 700 }}>Link PDF Google Drive (Manual)</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label style={{ ...lbl, flex: 1, minWidth: 240 }}>
                  <span>Tempel link Google Drive (setelah upload manual)</span>
                  <input style={inputStyle} value={linkDriveInput} onChange={(e) => setLinkDriveInput(e.target.value)} placeholder="https://drive.google.com/..." />
                </label>
                <button type="button" className="wms-btn" style={{ minHeight: 38, padding: '8px 12px' }} disabled={savingLink || busy} onClick={() => void saveDriveLink()}>
                  {savingLink ? 'Menyimpan...' : 'Simpan Link'}
                </button>
              </div>
            </div>

            <div style={{ borderTop: '1px solid #eef2f7', paddingTop: 12, display: 'grid', gap: 10 }}>
              <div style={{ fontSize: 12, color: '#64748b', fontWeight: 700 }}>Kirim via WhatsApp</div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <label style={{ ...lbl, width: 260 }}>
                  <span>No. WA Supplier (opsional)</span>
                  <input style={inputStyle} value={waPhone} onChange={(e) => setWaPhone(e.target.value)} placeholder="Contoh: 628123456789" />
                </label>
                <button type="button" className="wms-btn" style={{ minHeight: 38, padding: '8px 12px', borderColor: '#16a34a', color: '#166534', background: '#f0fdf4' }} onClick={openWhatsApp}>
                  Kirim WhatsApp
                </button>
              </div>
              <div style={{ fontSize: 11, color: '#94a3b8' }}>Pesan WA akan berisi ringkasan dokumen dan link PDF Google Drive (jika sudah diisi).</div>
            </div>

            {manager && (
              <div style={{ borderTop: '1px solid #eef2f7', paddingTop: 12, display: 'grid', gap: 10 }}>
                <div style={{ fontSize: 12, color: '#64748b', fontWeight: 700 }}>Aksi Supervisor (SPV/SUPERVISOR/HOD)</div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button type="button" className="wms-btn" style={{ minHeight: 36, padding: '8px 12px', borderColor: '#16a34a', color: '#166534', background: '#f0fdf4' }} disabled={busy || !!detailActionBusy || detail.status === 'APPROVED' || detail.status === 'CANCELLED' || detail.status === 'COMPLETED'} onClick={() => void runDetailAction('approve')}>
                    {detailActionBusy === 'approve' ? 'Memproses...' : 'Setujui (Approve)'}
                  </button>
                  <button type="button" className="wms-btn" style={{ minHeight: 36, padding: '8px 12px', borderColor: '#f59e0b', color: '#92400e', background: '#fffbeb' }} disabled={busy || !!detailActionBusy || detail.status === 'REJECTED' || detail.status === 'CANCELLED' || detail.status === 'COMPLETED'} onClick={() => void runDetailAction('reject')}>
                    {detailActionBusy === 'reject' ? 'Memproses...' : 'Tolak (Reject)'}
                  </button>
                  <button type="button" className="wms-btn wms-btn-danger" style={{ minHeight: 36, padding: '8px 12px' }} disabled={busy || !!detailActionBusy || detail.status === 'CANCELLED' || detail.status === 'COMPLETED'} onClick={() => void runDetailAction('cancel')}>
                    {detailActionBusy === 'cancel' ? 'Memproses...' : 'Batalkan PO'}
                  </button>
                </div>
                <label style={lbl}>
                  <span>Alasan Tolak (wajib jika Reject)</span>
                  <textarea value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} rows={3} style={{ ...inputStyle, minHeight: 72, height: 'auto', resize: 'vertical' }} placeholder="Tuliskan alasan penolakan..." />
                </label>
              </div>
            )}
          </div>
        )}
      </DialogModal>
    </section>
  );
}

function Info({ label, value, accent }: { label: string; value: React.ReactNode; accent?: string }) {
  return (
    <div style={{ padding: '10px 12px', border: '1px solid #eef2f7', borderRadius: 10, background: '#fcfcfd' }}>
      <div style={{ fontSize: 11, color: '#64748b', fontWeight: 600, marginBottom: 4 }}>{label}</div>
      <div style={{ fontSize: 13, color: accent || '#0f172a', fontWeight: 700, whiteSpace: 'pre-wrap' }}>{value}</div>
    </div>
  );
}

const lbl: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600 };
const numTd: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
