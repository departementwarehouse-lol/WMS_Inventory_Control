'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import AppShell from '@/components/AppShell';
import { ToastStack, type ToastItem, type ToastTone } from '@/components/ui/ToastBanner';
import StockTab from '@/components/workspace/StockTab';
import DashboardTab from '@/components/workspace/DashboardTab';
import InboundTab from '@/components/workspace/InboundTab';
import OutboundTab from '@/components/workspace/OutboundTab';
import OpnameTab from '@/components/workspace/OpnameTab';
import ProcurementTab from '@/components/workspace/ProcurementTab';
import ReportsTab from '@/components/workspace/ReportsTab';
import FatTab from '@/components/workspace/FatTab';
import { entityColor, entityLabel, monthRange, thisMonthWita, todayWitaIso } from '@/components/workspace/shared';
import { canAccessFat } from '@/lib/fat-access';
import { canViewOpnameResults } from '@/lib/opname-access';
import type {
  DashboardAnalyticsPayload,
  PlanningPayload,
  ProjectionPayload,
  InboundCounts,
  InboundItem,
  InboundKpi,
  OpnameCounts,
  OpnameItem,
  OpnameKpi,
  OpnamePagination,
  OutboundCounts,
  OutboundItem,
  OutboundKpi,
  OutboundPagination,
  OutboundSyncWarnings,
  ReportsDetailPayload,
  ReportsPayload,
  StockItem,
  WarehouseEntity,
  WorkspaceSummary,
  WorkspaceTabKey,
  WorkspaceUser,
} from '@/components/workspace/types';

type SummaryResponse = { ok: boolean; error?: string; summary?: WorkspaceSummary; stock?: StockItem[] };
type OutletLookupRow = { kodeOutlet: string; namaOutlet: string; kotaKab: string | null; leadTimeHari: number | null };

export default function WarehouseWorkspace({ entity, user }: { entity: WarehouseEntity; user: WorkspaceUser }) {
  const router = useRouter();
  const color = entityColor(entity);
  const label = entityLabel(entity);

  const [tab, setTab] = useState<WorkspaceTabKey>('dashboard');
  const [stockInitialView, setStockInitialView] = useState<'menu' | 'overview' | 'rop' | 'projection' | 'ledger'>('menu');
  const [month, setMonth] = useState(thisMonthWita());
  const [fromDate, setFromDate] = useState(() => monthRange(thisMonthWita()).start);
  const [toDate, setToDate] = useState(() => monthRange(thisMonthWita()).end);
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const [summary, setSummary] = useState<WorkspaceSummary | null>(null);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [inboundRows, setInboundRows] = useState<InboundItem[]>([]);
  const [inboundQ, setInboundQ] = useState('');
  const [inboundStatus, setInboundStatus] = useState('');
  const [inboundFrom, setInboundFrom] = useState('');
  const [inboundTo, setInboundTo] = useState('');
  const [inboundKpi, setInboundKpi] = useState<InboundKpi>({ pendingQc: 0, totalLolosQc: 0, totalReject: 0, totalSupplier: 0 });
  const [inboundCounts, setInboundCounts] = useState<InboundCounts>({ PENDING_QC: 0, PASSED: 0, PARTIAL: 0, REJECTED: 0, ALL: 0 });
  const [outboundRows, setOutboundRows] = useState<OutboundItem[]>([]);
  const [outboundQ, setOutboundQ] = useState('');
  const [outboundStatus, setOutboundStatus] = useState('');
  const [outboundFrom, setOutboundFrom] = useState('');
  const [outboundTo, setOutboundTo] = useState('');
  const [outboundOtd, setOutboundOtd] = useState('');
  const [outboundKpi, setOutboundKpi] = useState<OutboundKpi>({ totalOrder: 0, dalamProses: 0, sudahTerkirim: 0, otdOnTime: 0, otdDelay: 0, otdPercent: 0 });
  const [outboundCounts, setOutboundCounts] = useState<OutboundCounts>({ DRAFT: 0, PICKED: 0, DISPATCHED: 0, DELIVERED: 0, CANCELLED: 0, ALL: 0 });
  const [outboundPage, setOutboundPage] = useState(1);
  const [outboundAllDates, setOutboundAllDates] = useState(false);
  const [outboundPagination, setOutboundPagination] = useState<OutboundPagination | null>(null);
  const [outboundSyncWarnings, setOutboundSyncWarnings] = useState<OutboundSyncWarnings | null>(null);
  const [opnameRows, setOpnameRows] = useState<OpnameItem[]>([]);
  const [opnamePeriode, setOpnamePeriode] = useState(thisMonthWita());
  const [opnameStatus, setOpnameStatus] = useState('');
  const [opnameQ, setOpnameQ] = useState('');
  const [opnameAllDates, setOpnameAllDates] = useState(false);
  const [opnamePage, setOpnamePage] = useState(1);
  const [opnameKpi, setOpnameKpi] = useState<OpnameKpi>({ totalOpname: 0, openCount: 0, pendingCount: 0, discrepCount: 0, approvedCount: 0, totalSelisihApproved: 0 });
  const [opnameCounts, setOpnameCounts] = useState<OpnameCounts>({ OPEN: 0, PENDING: 0, DISCREPANCY: 0, APPROVED: 0, REJECTED: 0, CANCELLED: 0, ALL: 0, totalAll: 0, totalOpen: 0, totalPending: 0, totalDiscrepancy: 0, totalApproved: 0, totalRejected: 0, totalCancelled: 0 });
  const [opnamePagination, setOpnamePagination] = useState<OpnamePagination | null>(null);
  const [reportMonth, setReportMonth] = useState(thisMonthWita());
  const [reportFrom, setReportFrom] = useState('');
  const [reportTo, setReportTo] = useState('');
  const [reportAllDates, setReportAllDates] = useState(false);
  const [reportData, setReportData] = useState<ReportsPayload | null>(null);
  const [reportName, setReportName] = useState('summary');
  const [reportStatus, setReportStatus] = useState('');
  const [reportQ, setReportQ] = useState('');
  const [reportKodeBarang, setReportKodeBarang] = useState('');
  const [reportEkspedisi, setReportEkspedisi] = useState('');
  const [reportOutlet, setReportOutlet] = useState('');
  const [reportAccountId, setReportAccountId] = useState('');
  const [reportDetail, setReportDetail] = useState<ReportsDetailPayload | null>(null);
  const [outletOptions, setOutletOptions] = useState<OutletLookupRow[]>([]);
  const [dashboardYear, setDashboardYear] = useState<string>(() => todayWitaIso().slice(0, 4));
  const [dashboardData, setDashboardData] = useState<DashboardAnalyticsPayload | null>(null);
  const [planningLeadTime, setPlanningLeadTime] = useState('');
  const [planningData, setPlanningData] = useState<PlanningPayload | null>(null);
  const [projectionPeriode, setProjectionPeriode] = useState(() => thisMonthWita());
  const [projectionData, setProjectionData] = useState<ProjectionPayload | null>(null);

  const pushToast = useCallback((tone: ToastTone, message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts((prev) => [...prev, { id, tone, message }]);
  }, []);
  const closeToast = useCallback((id: string) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  const api = useCallback((path: string, init?: RequestInit) => fetch(path, { cache: 'no-store', ...init }), []);
  const postJson = useCallback(async (url: string, method: string, body: any) => {
    const res = await api(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) { router.replace('/login'); throw new Error('Sesi habis.'); }
    if (!res.ok || !json.ok) throw new Error(json.error || 'Permintaan gagal.');
    return json;
  }, [api, router]);

  const loadSummary = useCallback(async (opts?: { silent?: boolean; from?: string; to?: string }) => {
    if (!opts?.silent) setBusy(true);
    try {
      const f = opts?.from ?? fromDate;
      const t = opts?.to ?? toDate;
      const qs = new URLSearchParams({ month, from: f, to: t });
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/summary?${qs.toString()}`);
      const json = (await res.json()) as SummaryResponse;
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat summary.');
      setSummary(json.summary ?? null);
      setStock((json.stock ?? []) as StockItem[]);
    } catch (e: any) { if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat summary.'); }
    finally { if (!opts?.silent) setBusy(false); }
  }, [api, entity, month, fromDate, toDate, router, pushToast]);

  const loadDashboard = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setBusy(true);
    try {
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/dashboard-analytics?year=${encodeURIComponent(dashboardYear)}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat analitik dashboard.');
      setDashboardData(json as DashboardAnalyticsPayload);
    } catch (e: any) { if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat analitik dashboard.'); }
    finally { if (!opts?.silent) setBusy(false); }
  }, [api, entity, dashboardYear, router, pushToast]);

  const loadPlanning = useCallback(async (opts?: { silent?: boolean; leadTime?: string }) => {
    if (!opts?.silent) setBusy(true);
    try {
      const lt = (opts?.leadTime !== undefined ? opts.leadTime : planningLeadTime).trim();
      const qs = new URLSearchParams();
      if (lt) qs.set('leadTime', lt);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/planning${suffix}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat perencanaan.');
      setPlanningData(json as PlanningPayload);
    } catch (e: any) { if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat perencanaan.'); }
    finally { if (!opts?.silent) setBusy(false); }
  }, [api, entity, planningLeadTime, router, pushToast]);

  const loadProjection = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setBusy(true);
    try {
      const qs = new URLSearchParams({ periode: projectionPeriode });
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/projection?${qs.toString()}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat proyeksi stock.');
      setProjectionData(json as ProjectionPayload);
    } catch (e: any) { if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat proyeksi stock.'); }
    finally { if (!opts?.silent) setBusy(false); }
  }, [api, entity, projectionPeriode, router, pushToast]);

  const loadInbound = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setBusy(true);
    try {
      const qs = new URLSearchParams({ month, q: inboundQ });
      if (inboundStatus) qs.set('status', inboundStatus);
      if (inboundFrom) qs.set('from', inboundFrom);
      if (inboundTo) qs.set('to', inboundTo);
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/inbound?${qs.toString()}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat inbound.');
      setInboundRows(json.rows ?? []);
      setInboundKpi(json.kpi ?? { pendingQc: 0, totalLolosQc: 0, totalReject: 0, totalSupplier: 0 });
      setInboundCounts(json.counts ?? { PENDING_QC: 0, PASSED: 0, PARTIAL: 0, REJECTED: 0, ALL: 0 });
    } catch (e: any) { if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat inbound.'); }
    finally { if (!opts?.silent) setBusy(false); }
  }, [api, entity, month, inboundQ, inboundStatus, inboundFrom, inboundTo, router, pushToast]);

  const loadOutbound = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setBusy(true);
    try {
      const qs = new URLSearchParams({ month, q: outboundQ, page: String(outboundPage), pageSize: '10' });
      if (outboundStatus) qs.set('status', outboundStatus);
      if (outboundFrom) qs.set('from', outboundFrom);
      if (outboundTo) qs.set('to', outboundTo);
      if (outboundOtd) qs.set('otd', outboundOtd);
      if (outboundAllDates) qs.set('allDates', 'true');
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/outbound?${qs.toString()}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat outbound.');
      setOutboundRows(json.rows ?? []);
      setOutboundKpi(json.kpi ?? { totalOrder: 0, dalamProses: 0, sudahTerkirim: 0, otdOnTime: 0, otdDelay: 0, otdPercent: 0 });
      setOutboundCounts(json.counts ?? { DRAFT: 0, PICKED: 0, DISPATCHED: 0, DELIVERED: 0, CANCELLED: 0, ALL: 0 });
      setOutboundPagination(json.pagination ?? null);
      setOutboundSyncWarnings(json.syncWarnings ?? null);
    } catch (e: any) { if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat outbound.'); }
    finally { if (!opts?.silent) setBusy(false); }
  }, [api, entity, month, outboundQ, outboundStatus, outboundFrom, outboundTo, outboundOtd, outboundPage, outboundAllDates, router, pushToast]);

  const loadOpname = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setBusy(true);
    try {
      const qs = new URLSearchParams({ periode: opnamePeriode, page: String(opnamePage), pageSize: '10' });
      if (opnameStatus) qs.set('status', opnameStatus);
      if (opnameQ) qs.set('q', opnameQ);
      if (opnameAllDates) qs.set('allDates', 'true');
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/opname?${qs.toString()}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat opname.');
      setOpnameRows(json.rows ?? []);
      setOpnameKpi(json.kpi ?? { totalOpname: 0, openCount: 0, pendingCount: 0, discrepCount: 0, approvedCount: 0, totalSelisihApproved: 0 });
      setOpnameCounts(json.counts ?? { OPEN: 0, PENDING: 0, DISCREPANCY: 0, APPROVED: 0, REJECTED: 0, CANCELLED: 0, ALL: 0, totalAll: 0, totalOpen: 0, totalPending: 0, totalDiscrepancy: 0, totalApproved: 0, totalRejected: 0, totalCancelled: 0 });
      setOpnamePagination(json.pagination ?? null);
    } catch (e: any) { if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat opname.'); }
    finally { if (!opts?.silent) setBusy(false); }
  }, [api, entity, opnamePeriode, opnameStatus, opnameQ, opnameAllDates, opnamePage, router, pushToast]);

  const loadReports = useCallback(async (opts?: { silent?: boolean }) => {
    // Kartu Stok tanpa kode barang: jangan panggil API (hindari 404/toast spam).
    if (reportName === 'kartu_stok' && !reportKodeBarang) {
      setReportDetail({
        ok: true,
        entity,
        report: 'kartu_stok',
        filters: { month: reportMonth, from: reportFrom || null, to: reportTo || null, allDates: reportAllDates, status: reportStatus || null, q: reportQ },
        rows: [],
        summary: {},
        message: 'Pilih atau masukkan kode barang',
      });
      return;
    }
    if (!opts?.silent) setBusy(true);
    try {
      const qs = new URLSearchParams({ month: reportMonth, report: reportName });
      if (reportFrom) qs.set('from', reportFrom);
      if (reportTo) qs.set('to', reportTo);
      if (reportAllDates) qs.set('allDates', 'true');
      if (reportStatus) qs.set('status', reportStatus);
      if (reportQ) qs.set('q', reportQ);
      if (reportKodeBarang) qs.set('kodeBarang', reportKodeBarang);
      if (reportEkspedisi) qs.set('ekspedisi', reportEkspedisi);
      if (reportOutlet) qs.set('outlet', reportOutlet);
      if (reportAccountId) qs.set('accountId', reportAccountId);
      const res = await api(`/api/warehouse/${entity.toLowerCase()}/reports?${qs.toString()}`);
      const json = await res.json();
      if (res.status === 401) return router.replace('/login');
      if (!json.ok) throw new Error(json.error || 'Gagal memuat laporan.');
      if (reportName === 'summary') setReportData(json as ReportsPayload);
      else setReportDetail(json as ReportsDetailPayload);
    } catch (e: any) { if (!opts?.silent) pushToast('error', e.message || 'Gagal memuat laporan.'); }
    finally { if (!opts?.silent) setBusy(false); }
  }, [api, entity, reportMonth, reportFrom, reportTo, reportAllDates, reportName, reportStatus, reportQ, reportKodeBarang, reportEkspedisi, reportOutlet, reportAccountId, router, pushToast]);


  const loadOutletOptions = useCallback(async () => {
    try {
      const res = await api('/api/master-outlet/lookup');
      const json = await res.json();
      if (res.status === 401) return;
      if (!json.ok) return;
      setOutletOptions(Array.isArray(json.rows) ? (json.rows as OutletLookupRow[]) : []);
    } catch { /* non-blocking */ }
  }, [api]);

  useEffect(() => {
    try {
      const t = new URLSearchParams(window.location.search).get('tab');
      const allowed: WorkspaceTabKey[] = [
        'dashboard',
        'planning',
        'stok',
        'inbound',
        'outbound',
        'opname',
        'procurement',
        'reports',
        'fat',
      ];
      if (t === 'planning') {
        setTab('stok');
        setStockInitialView('rop');
      } else if (t && (allowed as string[]).includes(t)) {
        setTab(t as WorkspaceTabKey);
      }
    } catch {
      /* default dashboard */
    }
  }, []);

  useEffect(() => {
    if (tab === 'dashboard') void loadDashboard();
    if (tab === 'stok') void loadSummary();
    if (tab === 'inbound') void loadInbound();
    if (tab === 'outbound') void loadOutbound();
    if (tab === 'opname') void loadOpname();
    if (tab === 'reports') void loadReports();
  }, [tab, loadDashboard, loadPlanning, loadProjection, loadSummary, loadInbound, loadOutbound, loadOpname, loadReports]);

  useEffect(() => {
    if (tab !== 'outbound') void loadOutbound({ silent: true });
    if (tab !== 'opname') void loadOpname({ silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entity, month, opnamePeriode, tab]);

  useEffect(() => { void loadOutletOptions(); }, [loadOutletOptions]);
  useEffect(() => {
    const r = monthRange(month);
    setFromDate(r.start);
    setToDate(r.end);
  }, [month]);

  useEffect(() => { if (tab !== 'stok') void loadSummary({ silent: true }); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [entity, month, tab]);

  const refreshCurrent = useCallback(() => {
    if (tab === 'dashboard') void loadDashboard();
    else if (tab === 'stok') { void loadSummary(); void loadPlanning(); void loadProjection(); }
    else if (tab === 'inbound') void loadInbound();
    else if (tab === 'outbound') void loadOutbound();
    else if (tab === 'opname') void loadOpname();
    else if (tab === 'reports') void loadReports();
  }, [tab, loadDashboard, loadPlanning, loadProjection, loadSummary, loadInbound, loadOutbound, loadOpname, loadReports]);

  const counts = useMemo(() => {
    const activeDo = summary?.activeDoCount ?? 0;
    const openOpname = summary?.openOpnameCount ?? 0;
    const pendingQc = summary?.pendingQcCount ?? 0;
    return { activeDo, openOpname, pendingQc };
  }, [summary]);

  const activeTabLabel: Record<WorkspaceTabKey, string> = { dashboard: 'Dashboard Gudang', planning: 'Perencanaan (ROP/ROQ & Proyeksi)', stok: 'Kontrol Stok', inbound: 'Inbound & QC', outbound: 'Outbound DO', opname: 'Stock Opname', procurement: 'Pengajuan Order', reports: 'Laporan', fat: 'FAT / Akuntansi' };

  return (
    <AppShell
      user={user}
      activeModule={entity === 'EPIC' ? 'epic' : 'gea'}
      pageTitle={`${activeTabLabel[tab]} — ${label}`}
      pageSubtitle={`Workspace gudang ${label}`}
      workspaceNav={{ activeTab: tab, onTabChange: (t) => { if (t === 'stok') setStockInitialView('menu'); setTab(t); }, counts }}
      topbarRight={
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--text-subtle)', fontWeight: 600 }}>
            <span className="wms-hide-mobile">Bulan Kerja</span>
            <input type="month" value={month} onChange={(e) => { setMonth(e.target.value); setOutboundAllDates(false); setOutboundPage(1); }} className="wms-input" style={{ width: 150, minHeight: 32, height: 32, padding: '4px 10px', borderRadius: 8, fontSize: 12 }} />
          </label>
          <button type="button" onClick={refreshCurrent} className="wms-btn" disabled={busy} style={{ minHeight: 32, height: 32, padding: '4px 10px', borderRadius: 8, fontSize: 12, borderColor: color, color }}>
            {busy ? 'Memuat…' : '↻ Refresh'}
          </button>
        </div>
      }
    >
      <ToastStack items={toasts} onClose={closeToast} />

      {tab === 'dashboard' && (
        <DashboardTab
          entity={entity}
          color={color}
          busy={busy}
          data={dashboardData}
          year={dashboardYear}
          onYearChange={setDashboardYear}
          onReload={() => void loadDashboard()}
        />
      )}
      {tab === 'stok' && (
        <StockTab
          color={color}
          summary={summary}
          stock={stock}
          entity={entity}
          user={user}
          fromDate={fromDate}
          toDate={toDate}
          onFromDateChange={setFromDate}
          onToDateChange={setToDate}
          onApplyRange={() => void loadSummary()}
          onReload={() => void loadSummary()}
          pushToast={pushToast}
          busy={busy}
          planning={planningData}
          projection={projectionData}
          appliedLeadTime={planningLeadTime}
          onApplyPlanning={(leadTimeOverride) => {
            if (leadTimeOverride === planningLeadTime) void loadPlanning({ leadTime: leadTimeOverride });
            else setPlanningLeadTime(leadTimeOverride);
          }}
          projectionPeriode={projectionPeriode}
          onProjectionPeriodeChange={setProjectionPeriode}
          onImportProjection={async (rows) => {
            setBusy(true);
            try {
              const json = await postJson(`/api/warehouse/${entity.toLowerCase()}/projection/import`, 'POST', { rows });
              const s = json.summary ?? {};
              pushToast(s.failed > 0 ? 'warning' : 'success', `Import proyeksi: ${s.success || 0} berhasil, ${s.failed || 0} gagal.`);
              await loadProjection({ silent: true });
              return {
                success: Number(s.success) || 0,
                failed: Number(s.failed) || 0,
                errors: Array.isArray(json.errors) ? json.errors.map((e: any) => `Baris ${e.row} (${e.kodeBarang || '-'}): ${e.error}`) : [],
              };
            } catch (e: any) {
              pushToast('error', e.message || 'Gagal import proyeksi stock.');
              return { success: 0, failed: rows.length, errors: [e.message || 'Gagal import proyeksi stock.'] };
            } finally {
              setBusy(false);
            }
          }}
          loadPlanning={loadPlanning}
          loadProjection={loadProjection}
          initialView={stockInitialView}
        />
      )}
      {tab === 'inbound' && (
        <InboundTab entity={entity} color={color} busy={busy} rows={inboundRows} query={inboundQ} onQueryChange={setInboundQ} onSearch={() => void loadInbound()} stockOptions={stock} user={user}
          kpi={inboundKpi} counts={inboundCounts} statusFilter={inboundStatus} onStatusChange={setInboundStatus}
          fromDate={inboundFrom} toDate={inboundTo} onFromDateChange={setInboundFrom} onToDateChange={setInboundTo}
          onResetDate={() => { setInboundFrom(''); setInboundTo(''); }}
          onSubmit={async (form) => { setBusy(true); try { await postJson(`/api/warehouse/${entity.toLowerCase()}/inbound`, 'POST', { ...form, qtyDiterima: Number(form.qtyDiterima), qtyLolosQc: Number(form.qtyLolosQc), qtyReject: Number(form.qtyReject || 0) }); pushToast('success', 'Inbound berhasil disimpan.'); await loadInbound({ silent: true }); await loadSummary({ silent: true }); return true; } catch (e: any) { pushToast('error', e.message || 'Terjadi kesalahan.'); return false; } finally { setBusy(false); } }}
          onQcSubmit={async (payload) => { setBusy(true); try { await postJson(`/api/warehouse/${entity.toLowerCase()}/inbound`, 'PATCH', payload); pushToast('success', 'Terima & QC inbound berhasil disimpan.'); await loadInbound({ silent: true }); await loadSummary({ silent: true }); return true; } catch (e: any) { pushToast('error', e.message || 'Terjadi kesalahan.'); return false; } finally { setBusy(false); } }}
          onReload={async () => { await loadInbound({ silent: true }); await loadSummary({ silent: true }); }}
          onImport={async (rows) => {
            setBusy(true);
            try {
              const json = await postJson(`/api/warehouse/${entity.toLowerCase()}/inbound/import`, 'POST', { rows });
              const s = json.summary ?? {};
              pushToast(s.failed > 0 ? 'warning' : 'success', `Import inbound: ${s.success || 0} berhasil, ${s.failed || 0} gagal.`);
              await loadInbound({ silent: true });
              await loadSummary({ silent: true });
              return {
                success: Number(s.success) || 0,
                failed: Number(s.failed) || 0,
                errors: Array.isArray(json.errors) ? json.errors.map((e: any) => `Baris ${e.row} (${e.kodeBarang || '-'}): ${e.error}`) : [],
              };
            } catch (e: any) {
              pushToast('error', e.message || 'Gagal import inbound.');
              return { success: 0, failed: rows.length, errors: [e.message || 'Gagal import inbound.'] };
            } finally {
              setBusy(false);
            }
          }} />
      )}
      {tab === 'outbound' && (
        <OutboundTab entity={entity} color={color} busy={busy} rows={outboundRows} query={outboundQ} statusFilter={outboundStatus} onQueryChange={(v) => { setOutboundQ(v); setOutboundPage(1); }} onStatusChange={(v) => { setOutboundStatus(v); setOutboundPage(1); }} onSearch={() => void loadOutbound()} postJson={postJson} pushToast={pushToast} setBusy={setBusy} onReload={async () => { await loadOutbound({ silent: true }); await loadSummary({ silent: true }); }} stockOptions={stock} outletOptions={outletOptions} user={user}
          kpi={outboundKpi} counts={outboundCounts} fromDate={outboundFrom} toDate={outboundTo} onFromDateChange={(v) => { setOutboundFrom(v); setOutboundAllDates(false); setOutboundPage(1); }} onToDateChange={(v) => { setOutboundTo(v); setOutboundAllDates(false); setOutboundPage(1); }} onResetDate={() => { setOutboundFrom(''); setOutboundTo(''); setOutboundAllDates(true); setOutboundPage(1); }} otdFilter={outboundOtd} onOtdChange={(v) => { setOutboundOtd(v); setOutboundPage(1); }} onRefreshOutlets={loadOutletOptions} pagination={outboundPagination} onPageChange={setOutboundPage} syncWarnings={outboundSyncWarnings} month={month} allDates={outboundAllDates} />
      )}
      {tab === 'opname' && (
        <OpnameTab entity={entity} color={color} busy={busy} rows={opnameRows} periode={opnamePeriode} onPeriodeChange={(v) => { setOpnamePeriode(v); setOpnameAllDates(false); setOpnamePage(1); }} onSearch={() => void loadOpname()} postJson={postJson} pushToast={pushToast} setBusy={setBusy} onReload={async () => { await loadOpname({ silent: true }); await loadSummary({ silent: true }); }} user={user} stockOptions={stock}
          kpi={opnameKpi} counts={opnameCounts} statusFilter={opnameStatus} onStatusChange={(v) => { setOpnameStatus(v); setOpnamePage(1); }} allDates={opnameAllDates} onAllDates={() => { setOpnameAllDates(true); setOpnamePage(1); }} query={opnameQ} onQueryChange={(v) => { setOpnameQ(v); setOpnamePage(1); }} pagination={opnamePagination} onPageChange={setOpnamePage}
          onImport={async (rows, mode) => {
            setBusy(true);
            try {
              const json = await postJson(`/api/warehouse/${entity.toLowerCase()}/opname/import`, 'POST', { rows, mode });
              const s = json.summary ?? {};
              pushToast(s.failed > 0 ? 'warning' : 'success', `Import opname: ${s.success || 0} berhasil, ${s.failed || 0} gagal.`);
              await loadOpname({ silent: true });
              await loadSummary({ silent: true });
              return {
                success: Number(s.success) || 0,
                failed: Number(s.failed) || 0,
                errors: Array.isArray(json.errors) ? json.errors.map((e: any) => `Baris ${e.row} (${e.kodeBarang || '-'}): ${e.error}`) : [],
              };
            } catch (e: any) {
              pushToast('error', e.message || 'Gagal import opname.');
              return { success: 0, failed: rows.length, errors: [e.message || 'Gagal import opname.'] };
            } finally {
              setBusy(false);
            }
          }} />
      )}
      {tab === 'procurement' && (
        <ProcurementTab entity={entity} color={color} busy={busy} postJson={postJson} pushToast={pushToast} setBusy={setBusy} onReload={async () => { await loadSummary({ silent: true }); }} stockOptions={stock} user={user} />
      )}
      {tab === 'reports' && (
        <ReportsTab
          entity={entity}
          color={color}
          busy={busy}
          summaryData={reportData}
          detailData={reportDetail}
          activeReport={reportName}
          onReportChange={(key) => { setReportName(key); setReportStatus(''); setReportQ(''); setReportKodeBarang(''); setReportEkspedisi(''); setReportOutlet(''); setReportAccountId(''); setReportDetail(null); }}
          month={reportMonth}
          fromDate={reportFrom}
          toDate={reportTo}
          allDates={reportAllDates}
          onMonthChange={(v) => { setReportMonth(v); setReportAllDates(false); }}
          onFromDateChange={(v) => { setReportFrom(v); setReportAllDates(false); }}
          onToDateChange={(v) => { setReportTo(v); setReportAllDates(false); }}
          onAllDates={() => setReportAllDates(true)}
          statusFilter={reportStatus}
          onStatusChange={setReportStatus}
          query={reportQ}
          onQueryChange={setReportQ}
          kodeBarang={reportKodeBarang}
          onKodeBarangChange={setReportKodeBarang}
          ekspedisi={reportEkspedisi}
          onEkspedisiChange={setReportEkspedisi}
          outlet={reportOutlet}
          onOutletChange={setReportOutlet}
          onApplyFilters={(f) => {
            setReportMonth(f.month);
            setReportFrom(f.from);
            setReportTo(f.to);
            setReportAllDates(f.allDates);
            setReportStatus(f.status);
            setReportQ(f.q);
            setReportKodeBarang(f.kodeBarang);
            setReportEkspedisi(f.ekspedisi);
            setReportOutlet(f.outlet);
            setReportAccountId(f.accountId);
          }}
          onShow={() => void loadReports()}
          pushToast={pushToast}
          stockOptions={stock}
          accountId={reportAccountId}
          canAccessFatModule={canAccessFat(user.role)}
          canViewOpnameResults={canViewOpnameResults(user.role)}
        />
      )}
      {tab === 'fat' && (
        <FatTab entity={entity} color={color} busy={busy} postJson={postJson} pushToast={pushToast} user={user} />
      )}
    </AppShell>
  );
}
