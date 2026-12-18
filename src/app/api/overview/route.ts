import { and, gte, lte } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbEpic, dbGea, dbMaster } from '@/db';
import { leadTimeOutlet } from '@/db/schema/master';
import { outboundLog } from '@/db/schema/warehouse';
import { WITA_TIME_ZONE } from '@/lib/normalize';
import { canAccessOverview } from '@/lib/auth';
import { getSessionFromCookies } from '@/lib/server-auth';

type EntityKey = 'epic' | 'gea';

interface OutboundRow {
  noDo: string;
  tanggalOrder: string;
  namaOutlet: string | null;
  kodeOutlet: string;
  status: string;
  leadTimeHari: number | null;
  selisihHari: number | null;
}

interface LeadTimeRow {
  kodeOutlet: string;
  leadTimeHari: number | null;
}

interface DoAggregate {
  noDo: string;
  namaOutlet: string;
  kodeOutlet: string;
  tanggalOrder: string;
  month: number;
  status: string;
  leadTimeHari: number | null;
  selisihHari: number | null;
}

interface EntityMetrics {
  totalPo: number;
  onProgress: number;
  done: number;
  persenSelesai: number;
  onTimeDo: number;
  delayDo: number;
  persenOnTime: number;
}

interface DelayItem {
  entitas: 'CV. EPIC' | 'PT. GEA';
  entityKey: EntityKey;
  noDo: string;
  namaOutlet: string;
  tanggalOrder: string;
  leadTimeHari: number | null;
  selisihHari: number;
  status: string;
}

function getWitaYearMonth(now = new Date()): { year: number; month: number } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: WITA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  return {
    year: Number.isFinite(year) ? year : now.getUTCFullYear(),
    month: Number.isFinite(month) ? month : now.getUTCMonth() + 1,
  };
}

function clampMonth(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(12, Math.max(1, Math.trunc(value)));
}

function parseYear(value: string | null, fallback: number): number {
  if (!value) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  const year = Math.trunc(n);
  if (year < 2000 || year > 2100) return fallback;
  return year;
}

function parseMonth(value: string | null, fallback: number): number {
  if (!value) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return clampMonth(n);
}

function monthFromDateString(dateStr: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (!m) return null;
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? month : null;
}

function normalizeStatus(status: string | null | undefined): string {
  return (status || '').trim().toUpperCase();
}

function isCancelled(status: string): boolean {
  return status === 'CANCELLED' || status === 'CANCELED' || status === 'BATAL';
}

function isDone(status: string): boolean {
  return status === 'DELIVERED' || status === 'SELESAI' || status === 'DONE';
}

function isOnProgress(status: string): boolean {
  if (isCancelled(status) || isDone(status)) return false;
  return status.length > 0;
}

function percent(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10; // 1 decimal
}

function aggregateUniqueDos(rows: OutboundRow[], leadTimeMap: Map<string, number>): DoAggregate[] {
  const map = new Map<string, DoAggregate>();

  for (const row of rows) {
    const noDo = (row.noDo || '').trim();
    if (!noDo) continue;
    const tanggalOrder = (row.tanggalOrder || '').trim();
    const month = monthFromDateString(tanggalOrder);
    if (!month) continue;

    const status = normalizeStatus(row.status);
    const kodeOutlet = (row.kodeOutlet || '').trim();
    const namaOutlet = (row.namaOutlet || '').trim() || kodeOutlet || '-';
    const explicitLead = typeof row.leadTimeHari === 'number' && Number.isFinite(row.leadTimeHari)
      ? row.leadTimeHari
      : null;
    const fallbackLead = leadTimeMap.get(kodeOutlet);
    const leadTimeHari = explicitLead ?? (typeof fallbackLead === 'number' ? fallbackLead : null);
    const selisihHari = typeof row.selisihHari === 'number' && Number.isFinite(row.selisihHari)
      ? row.selisihHari
      : null;

    const existing = map.get(noDo);
    if (!existing) {
      map.set(noDo, {
        noDo,
        namaOutlet,
        kodeOutlet,
        tanggalOrder,
        month,
        status,
        leadTimeHari,
        selisihHari,
      });
      continue;
    }

    // Merge conservatively: prefer DONE status, keep earliest order date, keep largest delay.
    if (!isDone(existing.status) && isDone(status)) existing.status = status;
    if (!existing.tanggalOrder || (tanggalOrder && tanggalOrder < existing.tanggalOrder)) {
      existing.tanggalOrder = tanggalOrder;
      existing.month = monthFromDateString(existing.tanggalOrder) ?? existing.month;
    }
    if (!existing.namaOutlet || existing.namaOutlet === '-') existing.namaOutlet = namaOutlet;
    if (existing.leadTimeHari === null && leadTimeHari !== null) existing.leadTimeHari = leadTimeHari;
    if (selisihHari !== null && (existing.selisihHari === null || selisihHari > existing.selisihHari)) {
      existing.selisihHari = selisihHari;
    }
    // If any row is cancelled but another is not, keep non-cancelled.
    if (isCancelled(existing.status) && !isCancelled(status)) existing.status = status;
  }

  return Array.from(map.values());
}

function computeMetrics(dos: DoAggregate[], month: number): EntityMetrics {
  const monthDos = dos.filter((d) => d.month === month && !isCancelled(d.status));
  const totalPo = monthDos.length;
  const done = monthDos.filter((d) => isDone(d.status)).length;
  const onProgress = monthDos.filter((d) => isOnProgress(d.status)).length;

  const delivered = monthDos.filter((d) => isDone(d.status));
  const withDelayInfo = delivered.filter((d) => d.selisihHari !== null);
  const delayDo = withDelayInfo.filter((d) => (d.selisihHari ?? 0) > 0).length;
  const onTimeDo = withDelayInfo.filter((d) => (d.selisihHari ?? 0) <= 0).length;

  // If delivered DOs have no selisihHari but exist, count them as on-time unknown? Better keep neutral.
  // Use only DOs with known delay info for on-time percentage denominator.
  const onTimeDenom = onTimeDo + delayDo;

  return {
    totalPo,
    onProgress,
    done,
    persenSelesai: percent(done, totalPo),
    onTimeDo,
    delayDo,
    persenOnTime: percent(onTimeDo, onTimeDenom),
  };
}

function buildMonthlyTrend(epicDos: DoAggregate[], geaDos: DoAggregate[]) {
  const months = Array.from({ length: 12 }, (_, i) => i + 1);
  const monthLabel = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  return months.map((month, idx) => {
    const epic = epicDos.filter((d) => d.month === month && !isCancelled(d.status)).length;
    const gea = geaDos.filter((d) => d.month === month && !isCancelled(d.status)).length;
    return {
      month,
      label: monthLabel[idx],
      epic,
      gea,
      total: epic + gea,
    };
  });
}

function buildDelayList(
  epicDos: DoAggregate[],
  geaDos: DoAggregate[],
  month: number,
  limit = 10
): DelayItem[] {
  const mapToItems = (dos: DoAggregate[], entitas: 'CV. EPIC' | 'PT. GEA', entityKey: EntityKey): DelayItem[] =>
    dos
      .filter((d) => d.month === month && !isCancelled(d.status) && d.selisihHari !== null && (d.selisihHari ?? 0) > 0)
      .map((d) => ({
        entitas,
        entityKey,
        noDo: d.noDo,
        namaOutlet: d.namaOutlet,
        tanggalOrder: d.tanggalOrder,
        leadTimeHari: d.leadTimeHari,
        selisihHari: d.selisihHari ?? 0,
        status: d.status,
      }));

  return [...mapToItems(epicDos, 'CV. EPIC', 'epic'), ...mapToItems(geaDos, 'PT. GEA', 'gea')]
    .sort((a, b) => b.selisihHari - a.selisihHari || a.tanggalOrder.localeCompare(b.tanggalOrder))
    .slice(0, limit);
}

async function fetchOutboundYear(year: number) {
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const selectShape = {
    noDo: outboundLog.noDo,
    tanggalOrder: outboundLog.tanggalOrder,
    namaOutlet: outboundLog.namaOutlet,
    kodeOutlet: outboundLog.kodeOutlet,
    status: outboundLog.status,
    leadTimeHari: outboundLog.leadTimeHari,
    selisihHari: outboundLog.selisihHari,
  };

  const [epicRows, geaRows, leadRows] = await Promise.all([
    dbEpic
      .select(selectShape)
      .from(outboundLog)
      .where(and(gte(outboundLog.tanggalOrder, start), lte(outboundLog.tanggalOrder, end))),
    dbGea
      .select(selectShape)
      .from(outboundLog)
      .where(and(gte(outboundLog.tanggalOrder, start), lte(outboundLog.tanggalOrder, end))),
    dbMaster
      .select({
        kodeOutlet: leadTimeOutlet.kodeOutlet,
        leadTimeHari: leadTimeOutlet.leadTimeHari,
      })
      .from(leadTimeOutlet),
  ]);

  return { epicRows, geaRows, leadRows };
}

export async function GET(request: Request) {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return NextResponse.json({ ok: false, error: 'Belum login.' }, { status: 401 });
    }
    if (!canAccessOverview(session)) {
      return NextResponse.json({ ok: false, error: 'Akses ditolak. Executive Overview hanya untuk user dengan warehouse scope ALL.' }, { status: 403 });
    }

    const url = new URL(request.url);
    const now = getWitaYearMonth();
    const year = parseYear(url.searchParams.get('year'), now.year);
    const month = parseMonth(url.searchParams.get('month'), now.month);

    const { epicRows, geaRows, leadRows } = await fetchOutboundYear(year);

    const leadTimeMap = new Map<string, number>();
    for (const row of leadRows as LeadTimeRow[]) {
      const code = (row.kodeOutlet || '').trim();
      if (!code) continue;
      if (typeof row.leadTimeHari === 'number' && Number.isFinite(row.leadTimeHari)) {
        leadTimeMap.set(code, row.leadTimeHari);
      }
    }

    const epicDos = aggregateUniqueDos(epicRows as OutboundRow[], leadTimeMap);
    const geaDos = aggregateUniqueDos(geaRows as OutboundRow[], leadTimeMap);

    const epic = computeMetrics(epicDos, month);
    const gea = computeMetrics(geaDos, month);

    const combined: EntityMetrics = {
      totalPo: epic.totalPo + gea.totalPo,
      onProgress: epic.onProgress + gea.onProgress,
      done: epic.done + gea.done,
      persenSelesai: percent(epic.done + gea.done, epic.totalPo + gea.totalPo),
      onTimeDo: epic.onTimeDo + gea.onTimeDo,
      delayDo: epic.delayDo + gea.delayDo,
      persenOnTime: percent(epic.onTimeDo + gea.onTimeDo, epic.onTimeDo + epic.delayDo + gea.onTimeDo + gea.delayDo),
    };

    const monthlyTrend = buildMonthlyTrend(epicDos, geaDos);
    const delayList = buildDelayList(epicDos, geaDos, month, 10);

    return NextResponse.json({
      ok: true,
      period: { year, month },
      epic,
      gea,
      combined,
      monthlyTrend,
      delayList,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const isConfigError =
      message.includes('SESSION_SECRET') ||
      message.includes('DATABASE_URL_MASTER') ||
      message.includes('DATABASE_URL_EPIC') ||
      message.includes('DATABASE_URL_GEA');
    return NextResponse.json(
      {
        ok: false,
        error: isConfigError ? 'Konfigurasi server/database belum lengkap.' : 'Gagal memuat data overview.',
        detail: process.env.NODE_ENV === 'production' ? undefined : message,
      },
      { status: 500 }
    );
  }
}
