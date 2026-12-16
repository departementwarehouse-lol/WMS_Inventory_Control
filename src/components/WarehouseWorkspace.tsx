'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import AppNav from '@/components/AppNav';
import { ToastStack, type ToastItem, type ToastTone } from '@/components/ui/ToastBanner';
import WorkspaceNav from '@/components/workspace/WorkspaceNav';
import StockTab from '@/components/workspace/StockTab';
import InboundTab from '@/components/workspace/InboundTab';
import OutboundTab from '@/components/workspace/OutboundTab';
import OpnameTab from '@/components/workspace/OpnameTab';
import ProcurementTab from '@/components/workspace/ProcurementTab';
import { entityColor, entityLabel, thisMonthWita } from '@/components/workspace/shared';
import type {
  InboundItem,
  OpnameItem,
  OutboundItem,
  ProcurementItem,
  StockItem,
  WarehouseEntity,
  WorkspaceSummary,
  WorkspaceTabKey,
  WorkspaceUser,
} from '@/components/workspace/types';

type SummaryResponse = {
  ok: boolean;
  error?: string;
  summary?: WorkspaceSummary;
  stock?: StockItem[];
};

type OutletLookupRow = {
  kodeOutlet: string;
  namaOutlet: string;
  kotaKab: string | null;
  leadTimeHari: number | null;
};

export default function WarehouseWorkspace({ entity, user }: { entity: WarehouseEntity; user: WorkspaceUser }) {
  const router = useRouter();
  const color = entityColor(entity);
  const label = entityLabel(entity);
  const entityLogoSrc = entity === 'EPIC' ? '/images/logo-epic.png' : '/images/logo-gea.png';
  const entityLogoAlt = entity === 'EPIC' ? 'Logo CV. EPIC' : 'Logo PT. GEA';

  const [tab, setTab] = useState<WorkspaceTabKey>('stok');
  const [month, setMonth] = useState(thisMonthWita());
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Data state (shell owns loading/data)
  const [summary, setSummary] = useState<WorkspaceSummary | null>(null);
  const [stock, setStock] = useState<StockItem[]>([]);

  const [inboundRows, setInboundRows] = useState<InboundItem[]>([]);
  const [inboundQ, setInboundQ] = useState('');

  const [outboundRows, setOutboundRows] = useState<OutboundItem[]>([]);
  const [outboundQ, setOutboundQ] = useState('');
  const [outboundStatus, setOutboundStatus] = useState('');

  const [opnameRows, setOpnameRows] = useState<OpnameItem[]>([]);
  const [opnamePeriode, setOpnamePeriode] = useState(thisMonthWita());

  const [procRows, setProcRows] = useState<ProcurementItem[]>([]);
  const [procQ, setProcQ] = useState('');

  const [outletOptions, setOutletOptions] = useState<OutletLookupRow[]>([]);

  const pushToast = useCallback((tone: ToastTone, message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts((prev) => [...prev, { id, tone, message }]);
  }, []);
  const closeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const api = useCallback((path: string, init?: RequestInit) => fetch(path, { cache: 'no-store', ...init }), []);

  const postJson = useCallback(async (url: string, method: string, body: any) => {
    const res = await api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) { router.replace('/login'); throw new Error('Sesi habis.'); }
    if (!res.ok || !json.ok) throw new Error(json.error || 'Permintaan gagal.');
    return json;
  }, [api, router]);

  const loadSummary = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setBusy(true);
    try {
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/summary?month=${encodeURIComponent(month)}`);
      const json = (await res.json()) as SummaryResponse;
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat summary.');
      setSummary(json.summary ?? null);
      setStock((json.stock ?? []) as StockItem[]);
    } catch (e: any) {
      if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat summary.');
    } finally {
      if (!opts?.silent) setBusy(false);
    }
  }, [api, entity, month, router, pushToast]);

  const loadInbound = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setBusy(true);
    try {
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/inbound?month=${encodeURIComponent(month)}&q=${encodeURIComponent(inboundQ)}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat inbound.');
      setInboundRows(json.rows ?? []);
    } catch (e: any) {
      if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat inbound.');
    } finally {
      if (!opts?.silent) setBusy(false);
    }
  }, [api, entity, month, inboundQ, router, pushToast]);

  const loadOutbound = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setBusy(true);
    try {
      const qs = new URLSearchParams({ month, q: outboundQ });
      if (outboundStatus) qs.set('status', outboundStatus);
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/outbound?${qs.toString()}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat outbound.');
      setOutboundRows(json.rows ?? []);
    } catch (e: any) {
      if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat outbound.');
    } finally {
      if (!opts?.silent) setBusy(false);
    }
  }, [api, entity, month, outboundQ, outboundStatus, router, pushToast]);

  const loadOpname = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setBusy(true);
    try {
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/opname?periode=${encodeURIComponent(opnamePeriode)}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat opname.');
      setOpnameRows(json.rows ?? []);
    } catch (e: any) {
      if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat opname.');
    } finally {
      if (!opts?.silent) setBusy(false);
    }
  }, [api, entity, opnamePeriode, router, pushToast]);

  const loadProc = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setBusy(true);
    try {
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/procurement?q=${encodeURIComponent(procQ)}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat pengajuan order.');
      setProcRows(json.rows ?? []);
    } catch (e: any) {
      if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat pengajuan order.');
    } finally {
      if (!opts?.silent) setBusy(false);
    }
  }, [api, entity, procQ, router, pushToast]);

  const loadOutletOptions = useCallback(async () => {
    try {
      const res = await api('/api/master-outlet/lookup');
      const json = await res.json();
      if (res.status === 401) return;
      if (!json.ok) return;
      setOutletOptions(Array.isArray(json.rows) ? (json.rows as OutletLookupRow[]) : []);
    } catch {
      // non-blocking (autocomplete fallback: manual input masih bisa)
    }
  }, [api]);

  // Load active tab data
  useEffect(() => {
    if (tab === 'stok') void loadSummary();
    if (tab === 'inbound') void loadInbound();
    if (tab === 'outbound') void loadOutbound();
    if (tab === 'opname') void loadOpname();
    if (tab === 'procurement') void loadProc();
  }, [tab, loadSummary, loadInbound, loadOutbound, loadOpname, loadProc]);

  // Light indicator prefetch (counts for nav badges) without blocking UI.
  useEffect(() => {
    if (tab !== 'outbound') void loadOutbound({ silent: true });
    if (tab !== 'opname') void loadOpname({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity, month, opnamePeriode, tab]);

  // Prefetch master data for autocomplete (SKU from summary/stock, outlet lookup).
  useEffect(() => {
    void loadOutletOptions();
  }, [loadOutletOptions]);

  useEffect(() => {
    if (tab !== 'stok') void loadSummary({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity, month, tab]);

  const refreshCurrent = useCallback(() => {
    if (tab === 'stok') void loadSummary();
    else if (tab === 'inbound') void loadInbound();
    else if (tab === 'outbound') void loadOutbound();
    else if (tab === 'opname') void loadOpname();
    else void loadProc();
  }, [tab, loadSummary, loadInbound, loadOutbound, loadOpname, loadProc]);

  const counts = useMemo(() => {
    const activeDo = outboundRows.filter((r) => ['DRAFT', 'PICKED', 'DISPATCHED'].includes(String(r.status || '').toUpperCase())).length;
    const openOpname = opnameRows.filter((r) => String(r.statusRekonsiliasi || '').toUpperCase() === 'OPEN').length;
    return { activeDo, openOpname };
  }, [outboundRows, opnameRows]);

  const activeTabLabel: Record<WorkspaceTabKey, string> = {
    stok: 'Kontrol Stok',
    inbound: 'Inbound & QC',
    outbound: 'Outbound DO',
    opname: 'Stock Opname',
    procurement: 'Pengajuan Order',
  };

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
          <button onClick={refreshCurrent} style={buttonPrimary(color)} disabled={busy}>
            {busy ? 'Memuat...' : 'Refresh Data'}
          </button>
          <span style={{ fontSize: 12, color: '#64748b', paddingBottom: 10 }}>
            Tab aktif: <strong style={{ color: '#0f172a' }}>{activeTabLabel[tab]}</strong>
          </span>
        </div>
      </section>

      <WorkspaceNav active={tab} onChange={setTab} accentColor={color} counts={counts} />

      <ToastStack items={toasts} onClose={closeToast} />

      {tab === 'stok' && (
        <StockTab color={color} summary={summary} stock={stock} />
      )}

      {tab === 'inbound' && (
        <InboundTab
          entity={entity}
          color={color}
          busy={busy}
          rows={inboundRows}
          query={inboundQ}
          onQueryChange={setInboundQ}
          onSearch={() => void loadInbound()}
          stockOptions={stock}
          onSubmit={async (form) => {
            setBusy(true);
            try {
              await postJson(`/api/warehouse/${entity.toLowerCase()}/inbound`, 'POST', {
                ...form,
                qtyDiterima: Number(form.qtyDiterima),
                qtyLolosQc: Number(form.qtyLolosQc),
                qtyReject: Number(form.qtyReject || 0),
              });
              pushToast('success', 'Inbound berhasil disimpan.');
              await loadInbound({ silent: true });
              await loadSummary({ silent: true });
              return true;
            } catch (e: any) {
              pushToast('error', e.message || 'Terjadi kesalahan.');
              return false;
            } finally {
              setBusy(false);
            }
          }}
        />
      )}

      {tab === 'outbound' && (
        <OutboundTab
          entity={entity}
          color={color}
          busy={busy}
          rows={outboundRows}
          query={outboundQ}
          statusFilter={outboundStatus}
          onQueryChange={setOutboundQ}
          onStatusChange={setOutboundStatus}
          onSearch={() => void loadOutbound()}
          postJson={postJson}
          pushToast={pushToast}
          setBusy={setBusy}
          onReload={async () => { await loadOutbound({ silent: true }); await loadSummary({ silent: true }); }}
          stockOptions={stock}
          outletOptions={outletOptions}
        />
      )}

      {tab === 'opname' && (
        <OpnameTab
          entity={entity}
          color={color}
          busy={busy}
          rows={opnameRows}
          periode={opnamePeriode}
          onPeriodeChange={setOpnamePeriode}
          onSearch={() => void loadOpname()}
          postJson={postJson}
          pushToast={pushToast}
          setBusy={setBusy}
          onReload={async () => { await loadOpname({ silent: true }); await loadSummary({ silent: true }); }}
          user={user}
          stockOptions={stock}
        />
      )}

      {tab === 'procurement' && (
        <ProcurementTab
          entity={entity}
          color={color}
          busy={busy}
          rows={procRows}
          query={procQ}
          onQueryChange={setProcQ}
          onSearch={() => void loadProc()}
          postJson={postJson}
          pushToast={pushToast}
          setBusy={setBusy}
          onReload={async () => { await loadProc({ silent: true }); }}
          stockOptions={stock}
        />
      )}
    </main>
  );
}

const controlLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#4b5563', fontWeight: 600 };
const inputStyle: React.CSSProperties = { padding: '9px 10px', borderRadius: 8, border: '1px solid #d1d5db', background: '#fff', fontSize: 13, color: '#111827', minWidth: 0, minHeight: 40 };
const buttonPrimary = (color: string): React.CSSProperties => ({ padding: '10px 14px', borderRadius: 8, border: `1px solid ${color}`, background: color, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', minHeight: 40 });
