'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import AppNav from '@/components/AppNav';
import DialogModal from '@/components/ui/DialogModal';
import { ToastStack, type ToastItem, type ToastTone } from '@/components/ui/ToastBanner';

type Role = string;
type User = { id: number; username: string; namaLengkap: string; role: Role; warehouseScope?: string };
type Entity = 'EPIC' | 'GEA';

type StockRow = {
  kodeBarang: string;
  namaBarang: string;
  satuan: string;
  saldo: number;
  minStok: number;
  status: 'AMAN' | 'MENIPIS' | 'HABIS';
  aktif: boolean;
};

type SummaryResponse = {
  ok: boolean;
  error?: string;
  summary?: { totalSkuAktif: number; jumlahMenipis: number; jumlahHabis: number; totalDoBulanBerjalan: number; totalInboundBulanBerjalan: number };
  stock?: StockRow[];
};

type InboundRow = {
  id: number; tanggal: string; noDokumen: string; supplier: string | null; kodeBarang: string; namaBarang: string | null;
  qtyLolosQc: number; qtyReject: number; statusQc: string; pic: string | null;
};

type OutboundRow = {
  id: number; noDo: string; tanggalOrder: string; kodeOutlet: string; namaOutlet: string | null; kodeBarang: string; namaBarang: string | null;
  qty: number; status: string; leadTimeHari: number | null; selisihHari: number | null; noResi: string | null; tglAktualTiba: string | null;
};

type OpnameRow = {
  id: number; periode: string; tanggalSo: string; kodeBarang: string; namaBarang: string | null;
  stokSistem: number; stokFisik: number; selisih: number; statusRekonsiliasi: string; alasanSelisih: string | null; pic: string | null;
};

type ProcurementRow = {
  id: number; noPoSupplier: string; tanggalPengajuan: string; supplier: string | null; kodeBarang: string; namaBarang: string | null;
  qtyOrder: number; qtyTerealisasi: number; estimasiTiba: string | null; status: string;
};

const TABS = ['Kontrol Stok', 'Inbound & QC', 'Outbound DO', 'Stock Opname', 'Pengajuan Order'] as const;
type Tab = (typeof TABS)[number];

function entityColor(entity: Entity) {
  return entity === 'EPIC' ? '#EA580C' : '#1D4ED8';
}
function entityLabel(entity: Entity) {
  return entity === 'EPIC' ? 'CV. EPIC' : 'PT. GEA';
}
function thisMonthWita() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${y}-${m}`;
}

export default function WarehouseWorkspace({ entity, user }: { entity: Entity; user: User }) {
  const router = useRouter();
  const color = entityColor(entity);
  const label = entityLabel(entity);
  const [tab, setTab] = useState<Tab>('Kontrol Stok');
  const [month, setMonth] = useState(thisMonthWita());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null); // legacy fallback (unused by new toast)
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const pushToast = useCallback((tone: ToastTone, message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts((prev) => [...prev, { id, tone, message }]);
  }, []);
  const closeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Modal states
  const [dispatchModal, setDispatchModal] = useState<{ row: OutboundRow; noResi: string; tanggalDispatch: string } | null>(null);
  const [deliverModal, setDeliverModal] = useState<{ row: OutboundRow; tglAktualTiba: string } | null>(null);
  const [opnameModal, setOpnameModal] = useState<{ row: OpnameRow; alasanSelisih: string } | null>(null);
  const [poModal, setPoModal] = useState<{ row: ProcurementRow; qtyTerealisasi: string; status: string } | null>(null);

  // summary/stock
  const [summary, setSummary] = useState<SummaryResponse['summary'] | null>(null);
  const [stock, setStock] = useState<StockRow[]>([]);
  const [stockFilter, setStockFilter] = useState<'ALL' | 'AMAN' | 'MENIPIS' | 'HABIS'>('ALL');
  const [stockQ, setStockQ] = useState('');

  // inbound
  const [inboundRows, setInboundRows] = useState<InboundRow[]>([]);
  const [inboundQ, setInboundQ] = useState('');
  const [inboundForm, setInboundForm] = useState({ noDokumen: '', tanggal: '', supplier: '', kodeBarang: '', namaBarang: '', qtyDiterima: '', qtyLolosQc: '', qtyReject: '0', statusQc: 'PASSED', catatan: '' });

  // outbound
  const [outboundRows, setOutboundRows] = useState<OutboundRow[]>([]);
  const [outboundQ, setOutboundQ] = useState('');
  const [outboundStatus, setOutboundStatus] = useState('');
  const [outboundForm, setOutboundForm] = useState({ noDo: '', tanggalOrder: '', kodeOutlet: '', kodeBarang: '', qty: '', ekspedisi: '', catatan: '' });

  // opname
  const [opnameRows, setOpnameRows] = useState<OpnameRow[]>([]);
  const [opnamePeriode, setOpnamePeriode] = useState(thisMonthWita());
  const [opnameForm, setOpnameForm] = useState({ periode: thisMonthWita(), tanggalSo: '', kodeBarang: '', stokSistem: '', stokFisik: '', alasanSelisih: '' });

  // procurement
  const [procRows, setProcRows] = useState<ProcurementRow[]>([]);
  const [procQ, setProcQ] = useState('');
  const [procForm, setProcForm] = useState({ noPoSupplier: '', tanggalPengajuan: '', supplier: '', kodeBarang: '', qtyOrder: '', estimasiTiba: '', catatan: '' });

  const api = useCallback((path: string, init?: RequestInit) => fetch(path, { cache: 'no-store', ...init }), []);

  const loadSummary = useCallback(async () => {
    setBusy(true); 
    try {
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/summary?month=${encodeURIComponent(month)}`);
      const json = (await res.json()) as SummaryResponse;
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat summary.');
      setSummary(json.summary ?? null);
      setStock((json.stock ?? []) as StockRow[]);
    } catch (e: any) { pushToast('error', e.message || 'Gagal memuat summary.'); }
    finally { setBusy(false); }
  }, [api, entity, month, router, pushToast]);

  const loadInbound = useCallback(async () => {
    setBusy(true); 
    try {
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/inbound?month=${encodeURIComponent(month)}&q=${encodeURIComponent(inboundQ)}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat inbound.');
      setInboundRows(json.rows ?? []);
    } catch (e: any) { pushToast('error', e.message || 'Gagal memuat inbound.'); }
    finally { setBusy(false); }
  }, [api, entity, month, inboundQ, router, pushToast]);

  const loadOutbound = useCallback(async () => {
    setBusy(true); 
    try {
      const qs = new URLSearchParams({ month, q: outboundQ });
      if (outboundStatus) qs.set('status', outboundStatus);
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/outbound?${qs.toString()}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat outbound.');
      setOutboundRows(json.rows ?? []);
    } catch (e: any) { pushToast('error', e.message || 'Gagal memuat outbound.'); }
    finally { setBusy(false); }
  }, [api, entity, month, outboundQ, outboundStatus, router, pushToast]);

  const loadOpname = useCallback(async () => {
    setBusy(true); 
    try {
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/opname?periode=${encodeURIComponent(opnamePeriode)}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat opname.');
      setOpnameRows(json.rows ?? []);
    } catch (e: any) { pushToast('error', e.message || 'Gagal memuat opname.'); }
    finally { setBusy(false); }
  }, [api, entity, opnamePeriode, router, pushToast]);

  const loadProc = useCallback(async () => {
    setBusy(true); 
    try {
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/procurement?q=${encodeURIComponent(procQ)}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat pengajuan order.');
      setProcRows(json.rows ?? []);
    } catch (e: any) { pushToast('error', e.message || 'Gagal memuat pengajuan order.'); }
    finally { setBusy(false); }
  }, [api, entity, procQ, router, pushToast]);

  useEffect(() => {
    if (tab === 'Kontrol Stok') void loadSummary();
    if (tab === 'Inbound & QC') void loadInbound();
    if (tab === 'Outbound DO') void loadOutbound();
    if (tab === 'Stock Opname') void loadOpname();
    if (tab === 'Pengajuan Order') void loadProc();
  }, [tab, loadSummary, loadInbound, loadOutbound, loadOpname, loadProc]);

  async function postJson(url: string, method: string, body: any) {
    const res = await api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) { router.replace('/login'); throw new Error('Sesi habis.'); }
    if (!res.ok || !json.ok) throw new Error(json.error || 'Permintaan gagal.');
    return json;
  }

  const filteredStock = useMemo(() => {
    const q = stockQ.trim().toLowerCase();
    return stock.filter((s) => {
      if (stockFilter !== 'ALL' && s.status !== stockFilter) return false;
      if (!q) return true;
      return s.kodeBarang.toLowerCase().includes(q) || (s.namaBarang || '').toLowerCase().includes(q);
    });
  }, [stock, stockFilter, stockQ]);

  const entityLogoSrc = entity === 'EPIC' ? '/images/logo-epic.png' : '/images/logo-gea.png';
  const entityLogoAlt = entity === 'EPIC' ? 'Logo CV. EPIC' : 'Logo PT. GEA';

  async function submitInbound(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); 
    try {
      await postJson(`/api/warehouse/${entity.toLowerCase()}/inbound`, 'POST', {
        ...inboundForm,
        qtyDiterima: Number(inboundForm.qtyDiterima),
        qtyLolosQc: Number(inboundForm.qtyLolosQc),
        qtyReject: Number(inboundForm.qtyReject || 0),
      });
      pushToast('success', 'Inbound berhasil disimpan.');
      setInboundForm({ noDokumen: '', tanggal: '', supplier: '', kodeBarang: '', namaBarang: '', qtyDiterima: '', qtyLolosQc: '', qtyReject: '0', statusQc: 'PASSED', catatan: '' });
      await loadInbound(); await loadSummary();
    } catch (e: any) { pushToast('error', e.message || 'Terjadi kesalahan.'); } finally { setBusy(false); }
  }

  async function submitOutbound(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); 
    try {
      await postJson(`/api/warehouse/${entity.toLowerCase()}/outbound`, 'POST', { ...outboundForm, qty: Number(outboundForm.qty) });
      pushToast('success', 'DO baru berhasil dibuat (DRAFT).');
      setOutboundForm({ noDo: '', tanggalOrder: '', kodeOutlet: '', kodeBarang: '', qty: '', ekspedisi: '', catatan: '' });
      await loadOutbound(); await loadSummary();
    } catch (e: any) { pushToast('error', e.message || 'Terjadi kesalahan.'); } finally { setBusy(false); }
  }

  async function advanceOutbound(row: OutboundRow) {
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
      await postJson(`/api/warehouse/${entity.toLowerCase()}/outbound`, 'PATCH', { noDo: row.noDo, status: next });
      pushToast('success', `DO ${row.noDo} diperbarui ke ${next}.`);
      await loadOutbound(); await loadSummary();
    } catch (e: any) { pushToast('error', e.message || 'Terjadi kesalahan.'); } finally { setBusy(false); }
  }

  async function submitDispatchModal() {
    if (!dispatchModal) return;
    setBusy(true);
    try {
      await postJson(`/api/warehouse/${entity.toLowerCase()}/outbound`, 'PATCH', {
        noDo: dispatchModal.row.noDo,
        status: 'DISPATCHED',
        noResi: dispatchModal.noResi.trim() || undefined,
        tanggalDispatch: dispatchModal.tanggalDispatch || undefined,
      });
      pushToast('success', `DO ${dispatchModal.row.noDo} diperbarui ke DISPATCHED.`);
      setDispatchModal(null);
      await loadOutbound(); await loadSummary();
    } catch (e: any) { pushToast('error', e.message || 'Terjadi kesalahan.'); } finally { setBusy(false); }
  }

  async function submitDeliverModal() {
    if (!deliverModal) return;
    setBusy(true);
    try {
      await postJson(`/api/warehouse/${entity.toLowerCase()}/outbound`, 'PATCH', {
        noDo: deliverModal.row.noDo,
        status: 'DELIVERED',
        tglAktualTiba: deliverModal.tglAktualTiba || undefined,
      });
      pushToast('success', `DO ${deliverModal.row.noDo} diperbarui ke DELIVERED.`);
      setDeliverModal(null);
      await loadOutbound(); await loadSummary();
    } catch (e: any) { pushToast('error', e.message || 'Terjadi kesalahan.'); } finally { setBusy(false); }
  }

  async function submitOpname(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); 
    try {
      await postJson(`/api/warehouse/${entity.toLowerCase()}/opname`, 'POST', {
        ...opnameForm,
        stokSistem: Number(opnameForm.stokSistem),
        stokFisik: Number(opnameForm.stokFisik),
      });
      pushToast('success', 'Stock opname berhasil disimpan (OPEN).');
      setOpnameForm({ periode: opnamePeriode, tanggalSo: '', kodeBarang: '', stokSistem: '', stokFisik: '', alasanSelisih: '' });
      await loadOpname();
    } catch (e: any) { pushToast('error', e.message || 'Terjadi kesalahan.'); } finally { setBusy(false); }
  }

  async function approveOpname(row: OpnameRow) {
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
      await postJson(`/api/warehouse/${entity.toLowerCase()}/opname`, 'PATCH', { id: opnameModal.row.id, statusRekonsiliasi: 'APPROVED', alasanSelisih: alasan });
      pushToast('success', `Opname #${opnameModal.row.id} disetujui.`);
      setOpnameModal(null);
      await loadOpname(); await loadSummary();
    } catch (e: any) { pushToast('error', e.message || 'Terjadi kesalahan.'); } finally { setBusy(false); }
  }

  async function submitProc(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); 
    try {
      await postJson(`/api/warehouse/${entity.toLowerCase()}/procurement`, 'POST', { ...procForm, qtyOrder: Number(procForm.qtyOrder) });
      pushToast('success', 'Pengajuan order berhasil dibuat.');
      setProcForm({ noPoSupplier: '', tanggalPengajuan: '', supplier: '', kodeBarang: '', qtyOrder: '', estimasiTiba: '', catatan: '' });
      await loadProc();
    } catch (e: any) { pushToast('error', e.message || 'Terjadi kesalahan.'); } finally { setBusy(false); }
  }

  async function updateProc(row: ProcurementRow) {
    setPoModal({ row, qtyTerealisasi: String(row.qtyTerealisasi ?? 0), status: row.status || 'ON_PROGRESS' });
  }

  async function submitUpdateProc() {
    if (!poModal) return;
    const qty = Number(poModal.qtyTerealisasi);
    if (!Number.isFinite(qty) || qty < 0) {
      pushToast('error', 'Qty terealisasi tidak valid.');
      return;
    }
    setBusy(true);
    try {
      await postJson(`/api/warehouse/${entity.toLowerCase()}/procurement`, 'PATCH', {
        id: poModal.row.id,
        qtyTerealisasi: qty,
        ...(poModal.status.trim() ? { status: poModal.status.trim().toUpperCase() } : {}),
      });
      pushToast('success', `PO ${poModal.row.noPoSupplier} diperbarui.`);
      setPoModal(null);
      await loadProc();
    } catch (e: any) { pushToast('error', e.message || 'Terjadi kesalahan.'); } finally { setBusy(false); }
  }

  return (
    <main style={{ maxWidth: 1360, margin: '0 auto', padding: '20px 16px 40px' }}>
      <AppNav
        user={user}
        active={entity === 'EPIC' ? 'epic' : 'gea'}
        title={`Workspace Gudang ${label}`}
        subtitle={`Operasional gudang ${label} - stok, inbound, outbound, opname, dan procurement.`}
        accentColor={color}
        logoSrc={entityLogoSrc}
        logoAlt={entityLogoAlt}
      />

      <section className="wms-card" style={{ padding: 14, marginBottom: 12 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label style={controlLabel}>Bulan Kerja
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} style={inputStyle} />
          </label>
          <button onClick={() => { if (tab === 'Kontrol Stok') void loadSummary(); else if (tab === 'Inbound & QC') void loadInbound(); else if (tab === 'Outbound DO') void loadOutbound(); else if (tab === 'Stock Opname') void loadOpname(); else void loadProc(); }} style={buttonPrimary(color)} disabled={busy}>{busy ? 'Memuat...' : 'Refresh Data'}</button>
          <span style={{ fontSize: 12, color: '#64748b', paddingBottom: 10 }}>Mode tab: <strong style={{ color: '#0f172a' }}>{tab}</strong></span>
        </div>
      </section>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
        {TABS.map((t) => (
          <button key={t} onClick={() => setTab(t)} style={tab === t ? tabBtnActive(color) : tabBtn}>
            {t}
          </button>
        ))}
      </div>

      <ToastStack items={toasts} onClose={closeToast} />

      {tab === 'Kontrol Stok' && (
        <section style={{ marginTop: 14 }}>
          <div style={kpiGrid}>
            <KpiCard label="Total SKU Aktif" value={summary?.totalSkuAktif ?? 0} accent={color} />
            <KpiCard label="SKU Menipis" value={summary?.jumlahMenipis ?? 0} accent="#B45309" />
            <KpiCard label="SKU Habis" value={summary?.jumlahHabis ?? 0} accent="#B91C1C" />
            <KpiCard label="DO Bulan Ini" value={summary?.totalDoBulanBerjalan ?? 0} accent="#111827" />
            <KpiCard label="Inbound Bulan Ini" value={summary?.totalInboundBulanBerjalan ?? 0} accent="#111827" />
          </div>
          <div style={{ ...panel, marginTop: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end' }}>
              <label style={controlLabel}>Filter Status
                <select value={stockFilter} onChange={(e) => setStockFilter(e.target.value as any)} style={inputStyle}>
                  <option value="ALL">Semua</option>
                  <option value="AMAN">Aman</option>
                  <option value="MENIPIS">Menipis</option>
                  <option value="HABIS">Habis</option>
                </select>
              </label>
              <label style={{ ...controlLabel, flex: 1, minWidth: 220 }}>Cari Kode/Nama Barang
                <input value={stockQ} onChange={(e) => setStockQ(e.target.value)} placeholder="Kode atau nama..." style={inputStyle} />
              </label>
            </div>
            <div style={{ overflowX: 'auto', marginTop: 10 }}>
              <table style={tableStyle}>
                <thead><tr><th style={th}>Kode</th><th style={th}>Nama Barang</th><th style={th}>Satuan</th><th style={th}>Saldo</th><th style={th}>Min</th><th style={th}>Status</th></tr></thead>
                <tbody>
                  {filteredStock.length === 0 ? <tr><td style={td} colSpan={6}><span style={{ color: '#6b7280' }}>Tidak ada data stok.</span></td></tr> :
                    filteredStock.map((r) => (
                      <tr key={r.kodeBarang}>
                        <td style={td}>{r.kodeBarang}</td>
                        <td style={td}>{r.namaBarang}</td>
                        <td style={td}>{r.satuan}</td>
                        <td style={{ ...td, fontWeight: 700 }}>{r.saldo}</td>
                        <td style={td}>{r.minStok}</td>
                        <td style={td}><StatusPill status={r.status} /></td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {tab === 'Inbound & QC' && (
        <section style={{ marginTop: 14 }}>
          <div style={panel}>
            <h3 style={h3}>Input Penerimaan (Inbound + QC)</h3>
            <form onSubmit={submitInbound} style={formGrid}>
              <Field label="No Dokumen"><input style={inputStyle} value={inboundForm.noDokumen} onChange={(e) => setInboundForm({ ...inboundForm, noDokumen: e.target.value })} required /></Field>
              <Field label="Tanggal"><input style={inputStyle} type="date" value={inboundForm.tanggal} onChange={(e) => setInboundForm({ ...inboundForm, tanggal: e.target.value })} /></Field>
              <Field label="Supplier"><input style={inputStyle} value={inboundForm.supplier} onChange={(e) => setInboundForm({ ...inboundForm, supplier: e.target.value })} /></Field>
              <Field label="Kode Barang"><input style={inputStyle} value={inboundForm.kodeBarang} onChange={(e) => setInboundForm({ ...inboundForm, kodeBarang: e.target.value })} required /></Field>
              <Field label="Qty Diterima"><input style={inputStyle} type="number" step="any" value={inboundForm.qtyDiterima} onChange={(e) => setInboundForm({ ...inboundForm, qtyDiterima: e.target.value })} required /></Field>
              <Field label="Qty Lolos QC"><input style={inputStyle} type="number" step="any" value={inboundForm.qtyLolosQc} onChange={(e) => setInboundForm({ ...inboundForm, qtyLolosQc: e.target.value })} required /></Field>
              <Field label="Qty Reject"><input style={inputStyle} type="number" step="any" value={inboundForm.qtyReject} onChange={(e) => setInboundForm({ ...inboundForm, qtyReject: e.target.value })} /></Field>
              <Field label="Status QC">
                <select style={inputStyle} value={inboundForm.statusQc} onChange={(e) => setInboundForm({ ...inboundForm, statusQc: e.target.value })}>
                  <option value="PASSED">PASSED</option><option value="PARTIAL">PARTIAL</option><option value="REJECTED">REJECTED</option>
                </select>
              </Field>
              <div style={{ alignSelf: 'end' }}><button type="submit" style={buttonPrimary(color)} disabled={busy}>Simpan Inbound</button></div>
            </form>
          </div>
          <div style={{ ...panel, marginTop: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
              <h3 style={{ ...h3, margin: 0, flex: 1 }}>Riwayat Inbound</h3>
              <input style={{ ...inputStyle, maxWidth: 260 }} placeholder="Cari dokumen/SKU..." value={inboundQ} onChange={(e) => setInboundQ(e.target.value)} />
              <button style={buttonGhost} onClick={() => void loadInbound()} disabled={busy}>Cari</button>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={tableStyle}>
                <thead><tr><th style={th}>Tanggal</th><th style={th}>No Dokumen</th><th style={th}>Supplier</th><th style={th}>Kode</th><th style={th}>Nama</th><th style={th}>Lolos QC</th><th style={th}>Reject</th><th style={th}>Status</th><th style={th}>PIC</th></tr></thead>
                <tbody>
                  {inboundRows.length === 0 ? <tr><td style={td} colSpan={9}><span style={{ color: '#6b7280' }}>Belum ada data inbound.</span></td></tr> :
                    inboundRows.map((r) => (
                      <tr key={r.id}><td style={td}>{r.tanggal}</td><td style={td}>{r.noDokumen}</td><td style={td}>{r.supplier || '-'}</td><td style={td}>{r.kodeBarang}</td><td style={td}>{r.namaBarang || '-'}</td><td style={td}>{r.qtyLolosQc}</td><td style={td}>{r.qtyReject}</td><td style={td}>{r.statusQc}</td><td style={td}>{r.pic || '-'}</td></tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {tab === 'Outbound DO' && (
        <section style={{ marginTop: 14 }}>
          <div style={panel}>
            <h3 style={h3}>Buat DO Baru (Draft)</h3>
            <form onSubmit={submitOutbound} style={formGrid}>
              <Field label="No. DO"><input style={inputStyle} value={outboundForm.noDo} onChange={(e) => setOutboundForm({ ...outboundForm, noDo: e.target.value })} required /></Field>
              <Field label="Tanggal Order"><input style={inputStyle} type="date" value={outboundForm.tanggalOrder} onChange={(e) => setOutboundForm({ ...outboundForm, tanggalOrder: e.target.value })} /></Field>
              <Field label="Kode Outlet"><input style={inputStyle} value={outboundForm.kodeOutlet} onChange={(e) => setOutboundForm({ ...outboundForm, kodeOutlet: e.target.value })} required placeholder="Kode outlet (DB_MASTER)" /></Field>
              <Field label="Kode Barang"><input style={inputStyle} value={outboundForm.kodeBarang} onChange={(e) => setOutboundForm({ ...outboundForm, kodeBarang: e.target.value })} required /></Field>
              <Field label="Qty"><input style={inputStyle} type="number" step="any" value={outboundForm.qty} onChange={(e) => setOutboundForm({ ...outboundForm, qty: e.target.value })} required /></Field>
              <Field label="Ekspedisi (opsional)"><input style={inputStyle} value={outboundForm.ekspedisi} onChange={(e) => setOutboundForm({ ...outboundForm, ekspedisi: e.target.value })} /></Field>
              <div style={{ alignSelf: 'end' }}><button type="submit" style={buttonPrimary(color)} disabled={busy}>Simpan DO</button></div>
            </form>
            <p style={{ margin: '8px 0 0', fontSize: 12, color: '#6b7280' }}>Stok divalidasi sebelum simpan. Nama outlet & lead time diambil otomatis dari DB_MASTER (jika tersedia).</p>
          </div>
          <div style={{ ...panel, marginTop: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
              <h3 style={{ ...h3, margin: 0, flex: 1 }}>Daftar Outbound DO</h3>
              <select style={inputStyle} value={outboundStatus} onChange={(e) => setOutboundStatus(e.target.value)}>
                <option value="">Semua Status</option>
                <option value="DRAFT">DRAFT</option><option value="PICKED">PICKED</option><option value="DISPATCHED">DISPATCHED</option><option value="DELIVERED">DELIVERED</option><option value="CANCELLED">CANCELLED</option>
              </select>
              <input style={{ ...inputStyle, maxWidth: 220 }} placeholder="Cari No DO / outlet..." value={outboundQ} onChange={(e) => setOutboundQ(e.target.value)} />
              <button style={buttonGhost} onClick={() => void loadOutbound()} disabled={busy}>Cari</button>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={tableStyle}>
                <thead><tr><th style={th}>No DO</th><th style={th}>Tgl Order</th><th style={th}>Outlet</th><th style={th}>Kode Barang</th><th style={th}>Qty</th><th style={th}>Status</th><th style={th}>LT</th><th style={th}>Selisih</th><th style={th}>Aksi</th></tr></thead>
                <tbody>
                  {outboundRows.length === 0 ? <tr><td style={td} colSpan={9}><span style={{ color: '#6b7280' }}>Belum ada data outbound.</span></td></tr> :
                    outboundRows.map((r) => {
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
        </section>
      )}

      {tab === 'Stock Opname' && (
        <section style={{ marginTop: 14 }}>
          <div style={panel}>
            <h3 style={h3}>Input Hasil Hitung Fisik</h3>
            <form onSubmit={submitOpname} style={formGrid}>
              <Field label="Periode (YYYY-MM)"><input style={inputStyle} value={opnameForm.periode} onChange={(e) => setOpnameForm({ ...opnameForm, periode: e.target.value })} placeholder="2026-03" required /></Field>
              <Field label="Tanggal SO"><input style={inputStyle} type="date" value={opnameForm.tanggalSo} onChange={(e) => setOpnameForm({ ...opnameForm, tanggalSo: e.target.value })} /></Field>
              <Field label="Kode Barang"><input style={inputStyle} value={opnameForm.kodeBarang} onChange={(e) => setOpnameForm({ ...opnameForm, kodeBarang: e.target.value })} required /></Field>
              <Field label="Stok Sistem"><input style={inputStyle} type="number" step="any" value={opnameForm.stokSistem} onChange={(e) => setOpnameForm({ ...opnameForm, stokSistem: e.target.value })} required /></Field>
              <Field label="Stok Fisik"><input style={inputStyle} type="number" step="any" value={opnameForm.stokFisik} onChange={(e) => setOpnameForm({ ...opnameForm, stokFisik: e.target.value })} required /></Field>
              <Field label="Alasan Selisih (opsional)"><input style={inputStyle} value={opnameForm.alasanSelisih} onChange={(e) => setOpnameForm({ ...opnameForm, alasanSelisih: e.target.value })} /></Field>
              <div style={{ alignSelf: 'end' }}><button type="submit" style={buttonPrimary(color)} disabled={busy}>Simpan Opname</button></div>
            </form>
          </div>
          <div style={{ ...panel, marginTop: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
              <h3 style={{ ...h3, margin: 0, flex: 1 }}>Daftar Stock Opname</h3>
              <input style={{ ...inputStyle, maxWidth: 160 }} value={opnamePeriode} onChange={(e) => setOpnamePeriode(e.target.value)} placeholder="YYYY-MM" />
              <button style={buttonGhost} onClick={() => void loadOpname()} disabled={busy}>Muat</button>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={tableStyle}>
                <thead><tr><th style={th}>Periode</th><th style={th}>Tanggal</th><th style={th}>Kode</th><th style={th}>Nama</th><th style={th}>Sistem</th><th style={th}>Fisik</th><th style={th}>Selisih</th><th style={th}>Status</th><th style={th}>Aksi</th></tr></thead>
                <tbody>
                  {opnameRows.length === 0 ? <tr><td style={td} colSpan={9}><span style={{ color: '#6b7280' }}>Belum ada data opname.</span></td></tr> :
                    opnameRows.map((r) => (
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
            <p style={{ margin: '8px 0 0', fontSize: 12, color: '#6b7280' }}>Hanya role SPV yang dapat approve rekonsiliasi (OPEN â†’ APPROVED) dengan alasan selisih.</p>
          </div>
        </section>
      )}

      {tab === 'Pengajuan Order' && (
        <section style={{ marginTop: 14 }}>
          <div style={panel}>
            <h3 style={h3}>Buat Pengajuan Order Supplier</h3>
            <form onSubmit={submitProc} style={formGrid}>
              <Field label="No PO Supplier"><input style={inputStyle} value={procForm.noPoSupplier} onChange={(e) => setProcForm({ ...procForm, noPoSupplier: e.target.value })} required /></Field>
              <Field label="Tanggal Pengajuan"><input style={inputStyle} type="date" value={procForm.tanggalPengajuan} onChange={(e) => setProcForm({ ...procForm, tanggalPengajuan: e.target.value })} /></Field>
              <Field label="Supplier"><input style={inputStyle} value={procForm.supplier} onChange={(e) => setProcForm({ ...procForm, supplier: e.target.value })} /></Field>
              <Field label="Kode Barang"><input style={inputStyle} value={procForm.kodeBarang} onChange={(e) => setProcForm({ ...procForm, kodeBarang: e.target.value })} required /></Field>
              <Field label="Qty Order"><input style={inputStyle} type="number" step="any" value={procForm.qtyOrder} onChange={(e) => setProcForm({ ...procForm, qtyOrder: e.target.value })} required /></Field>
              <Field label="Estimasi Tiba"><input style={inputStyle} type="date" value={procForm.estimasiTiba} onChange={(e) => setProcForm({ ...procForm, estimasiTiba: e.target.value })} /></Field>
              <div style={{ alignSelf: 'end' }}><button type="submit" style={buttonPrimary(color)} disabled={busy}>Simpan PO</button></div>
            </form>
          </div>
          <div style={{ ...panel, marginTop: 12 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginBottom: 8 }}>
              <h3 style={{ ...h3, margin: 0, flex: 1 }}>Daftar Pengajuan Order</h3>
              <input style={{ ...inputStyle, maxWidth: 240 }} placeholder="Cari PO/supplier/SKU..." value={procQ} onChange={(e) => setProcQ(e.target.value)} />
              <button style={buttonGhost} onClick={() => void loadProc()} disabled={busy}>Cari</button>
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table style={tableStyle}>
                <thead><tr><th style={th}>No PO</th><th style={th}>Tanggal</th><th style={th}>Supplier</th><th style={th}>Kode</th><th style={th}>Nama</th><th style={th}>Order</th><th style={th}>Realisasi</th><th style={th}>ETA</th><th style={th}>Status</th><th style={th}>Aksi</th></tr></thead>
                <tbody>
                  {procRows.length === 0 ? <tr><td style={td} colSpan={10}><span style={{ color: '#6b7280' }}>Belum ada pengajuan order.</span></td></tr> :
                    procRows.map((r) => (
                      <tr key={r.id}>
                        <td style={td}>{r.noPoSupplier}</td><td style={td}>{r.tanggalPengajuan}</td><td style={td}>{r.supplier || '-'}</td><td style={td}>{r.kodeBarang}</td><td style={td}>{r.namaBarang || '-'}</td>
                        <td style={td}>{r.qtyOrder}</td><td style={td}>{r.qtyTerealisasi}</td><td style={td}>{r.estimasiTiba || '-'}</td>
                        <td style={td}><StatusPill status={r.status} /></td>
                        <td style={td}><button style={smallBtn(color)} onClick={() => void updateProc(r)} disabled={busy}>Update</button></td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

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

      <DialogModal
        open={!!poModal}
        title="Update Realisasi PO"
        description={poModal ? `Perbarui realisasi untuk ${poModal.row.noPoSupplier} (Qty order: ${poModal.row.qtyOrder}).` : undefined}
        confirmLabel="Simpan Update"
        onClose={() => !busy && setPoModal(null)}
        onConfirm={() => void submitUpdateProc()}
        busy={busy}
      >
        {poModal && (
          <div style={{ display: 'grid', gap: 12 }}>
            <label className="wms-field-label">
              Qty Terealisasi
              <input className="wms-input" type="number" min={0} step="any" value={poModal.qtyTerealisasi} onChange={(e) => setPoModal({ ...poModal, qtyTerealisasi: e.target.value })} />
            </label>
            <label className="wms-field-label">
              Status PO
              <select className="wms-select" value={poModal.status} onChange={(e) => setPoModal({ ...poModal, status: e.target.value })}>
                <option value="ON_PROGRESS">ON_PROGRESS</option>
                <option value="PARTIAL">PARTIAL</option>
                <option value="COMPLETED">COMPLETED</option>
                <option value="CANCELLED">CANCELLED</option>
              </select>
              <span className="wms-field-hint">Pilih status sesuai realisasi penerimaan.</span>
            </label>
          </div>
        )}
      </DialogModal>
    </main>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label style={controlLabel}><span>{label}</span>{children}</label>;
}

function KpiCard({ label, value, accent }: { label: string; value: number | string; accent: string }) {
  return (
    <div style={{ ...panel, padding: 14 }}>
      <div style={{ fontSize: 12, color: '#6b7280', fontWeight: 600 }}>{label}</div>
      <div style={{ marginTop: 6, fontSize: 26, fontWeight: 800, color: accent }}>{value}</div>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const s = (status || '').toUpperCase();
  const map: Record<string, { bg: string; fg: string; bd: string }> = {
    AMAN: { bg: '#ecfdf5', fg: '#047857', bd: '#a7f3d0' },
    MENIPIS: { bg: '#fffbeb', fg: '#b45309', bd: '#fde68a' },
    HABIS: { bg: '#fef2f2', fg: '#b91c1c', bd: '#fecaca' },
    DELIVERED: { bg: '#ecfdf5', fg: '#047857', bd: '#a7f3d0' },
    COMPLETED: { bg: '#ecfdf5', fg: '#047857', bd: '#a7f3d0' },
    APPROVED: { bg: '#ecfdf5', fg: '#047857', bd: '#a7f3d0' },
    PASSED: { bg: '#ecfdf5', fg: '#047857', bd: '#a7f3d0' },
    DISPATCHED: { bg: '#eff6ff', fg: '#1d4ed8', bd: '#bfdbfe' },
    PICKED: { bg: '#fff7ed', fg: '#c2410c', bd: '#fed7aa' },
    DRAFT: { bg: '#f3f4f6', fg: '#374151', bd: '#d1d5db' },
    ON_PROGRESS: { bg: '#fff7ed', fg: '#c2410c', bd: '#fed7aa' },
    PARTIAL: { bg: '#fffbeb', fg: '#b45309', bd: '#fde68a' },
    OPEN: { bg: '#fff7ed', fg: '#c2410c', bd: '#fed7aa' },
    CANCELLED: { bg: '#fef2f2', fg: '#b91c1c', bd: '#fecaca' },
    REJECTED: { bg: '#fef2f2', fg: '#b91c1c', bd: '#fecaca' },
  };
  const c = map[s] || { bg: '#f3f4f6', fg: '#374151', bd: '#d1d5db' };
  return <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: c.fg, background: c.bg, border: `1px solid ${c.bd}` }}>{s || '-'}</span>;
}

const EPIC = '#EA580C';
const GEA = '#1D4ED8';
const headerStyle: React.CSSProperties = { display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'flex-start', padding: '18px 20px', background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12 };
const navStyle: React.CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 };
const navLink: React.CSSProperties = { display: 'inline-block', padding: '8px 12px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', color: '#374151', textDecoration: 'none', fontSize: 13, fontWeight: 600 };
const navLinkActive = (color: string): React.CSSProperties => ({ ...navLink, border: `1px solid ${color}`, color, background: '#fff' });
const navLinkDisabled: React.CSSProperties = { ...navLink, color: '#9ca3af', border: '1px solid #e5e7eb', background: '#f9fafb', cursor: 'not-allowed' };
const panel: React.CSSProperties = { background: '#fff', border: '1px solid #e5e7eb', borderRadius: 12, padding: 16 };
const h3: React.CSSProperties = { margin: '0 0 10px', fontSize: 15, color: '#111827' };
const kpiGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 };
const formGrid: React.CSSProperties = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 };
const controlLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600 };
const inputStyle: React.CSSProperties = { padding: '9px 10px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', fontSize: 13, color: '#111827', minWidth: 0 };
const buttonPrimary = (color: string): React.CSSProperties => ({ padding: '10px 14px', borderRadius: 8, border: `1px solid ${color}`, background: color, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' });
const buttonGhost: React.CSSProperties = { padding: '10px 14px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', color: '#374151', fontSize: 13, fontWeight: 600, cursor: 'pointer' };
const smallBtn = (color: string): React.CSSProperties => ({ padding: '6px 10px', borderRadius: 7, border: `1px solid ${color}`, background: '#fff', color, fontSize: 12, fontWeight: 700, cursor: 'pointer' });
const tabBtn: React.CSSProperties = { padding: '9px 12px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', color: '#374151', fontSize: 13, fontWeight: 600, cursor: 'pointer' };
const tabBtnActive = (color: string): React.CSSProperties => ({ ...tabBtn, border: `1px solid ${color}`, color, background: '#fff', boxShadow: `inset 0 -2px 0 ${color}` });
const tableStyle: React.CSSProperties = { width: '100%', borderCollapse: 'collapse', fontSize: 13 };
const th: React.CSSProperties = { textAlign: 'left', padding: '10px 8px', borderBottom: '1px solid #d1d5db', color: '#374151', fontWeight: 700, whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '9px 8px', borderBottom: '1px solid #f3f4f6', color: '#111827', verticalAlign: 'top', whiteSpace: 'nowrap' };
const okBox: React.CSSProperties = { marginTop: 12, padding: '10px 12px', borderRadius: 8, background: '#ecfdf5', border: '1px solid #a7f3d0', color: '#065f46', fontSize: 13 };
const errBox: React.CSSProperties = { marginTop: 12, padding: '10px 12px', borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 13 };
function entityBadge(color: string): React.CSSProperties { return { display: 'inline-block', padding: '3px 10px', borderRadius: 999, border: `1px solid ${color}`, color, fontSize: 12, fontWeight: 700, background: '#fff' }; }

