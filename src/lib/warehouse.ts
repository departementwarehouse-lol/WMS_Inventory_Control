import { normalizeDateToWitaIso } from './normalize';

export type StockStatus = 'AMAN' | 'MENIPIS' | 'HABIS';

export type OutboundStatus = 'DRAFT' | 'PICKED' | 'DISPATCHED' | 'DELIVERED' | 'CANCELLED';

export const OUTBOUND_STATUS_FLOW: OutboundStatus[] = [
  'DRAFT',
  'PICKED',
  'DISPATCHED',
  'DELIVERED',
];

export function computeStockSaldo(input: {
  stokAwal: number;
  totalInboundLolosQc: number;
  totalOutboundNonCancelled: number;
  penyesuaianOpnameApproved: number;
}): number {
  return (
    input.stokAwal +
    input.totalInboundLolosQc -
    input.totalOutboundNonCancelled +
    input.penyesuaianOpnameApproved
  );
}

export function getStockStatus(saldo: number, minStok: number): StockStatus {
  if (saldo <= 0) return 'HABIS';
  if (saldo <= minStok) return 'MENIPIS';
  return 'AMAN';
}

export function isOutboundStatus(value: unknown): value is OutboundStatus {
  return (
    value === 'DRAFT' ||
    value === 'PICKED' ||
    value === 'DISPATCHED' ||
    value === 'DELIVERED' ||
    value === 'CANCELLED'
  );
}

export function canTransitionOutboundStatus(from: OutboundStatus, to: OutboundStatus): boolean {
  if (from === to) return true;
  if (to === 'CANCELLED') {
    return from === 'DRAFT' || from === 'PICKED' || from === 'DISPATCHED';
  }
  const fromIdx = OUTBOUND_STATUS_FLOW.indexOf(from);
  const toIdx = OUTBOUND_STATUS_FLOW.indexOf(to);
  return fromIdx >= 0 && toIdx === fromIdx + 1;
}

export function getTodayWitaIso(now = new Date()): string {
  return normalizeDateToWitaIso(now) ?? new Date().toISOString().slice(0, 10);
}

export function parseIsoDateToUtcMs(dateIso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!m) return null;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(ms) ? ms : null;
}

export function diffDaysIso(fromDateIso: string, toDateIso: string): number | null {
  const fromMs = parseIsoDateToUtcMs(fromDateIso);
  const toMs = parseIsoDateToUtcMs(toDateIso);
  if (fromMs === null || toMs === null) return null;
  return Math.round((toMs - fromMs) / 86_400_000);
}

/**
 * Computes selisihHari (actual vs lead time). Positive means late.
 * Uses actual transit days from tanggalOrder to tglAktualTiba minus leadTimeHari.
 */
export function computeSelisihHari(input: {
  tanggalOrder: string;
  tglAktualTiba: string;
  leadTimeHari: number | null;
}): number | null {
  const actualDays = diffDaysIso(input.tanggalOrder, input.tglAktualTiba);
  if (actualDays === null) return null;
  const lead = typeof input.leadTimeHari === 'number' && Number.isFinite(input.leadTimeHari)
    ? input.leadTimeHari
    : 0;
  return actualDays - lead;
}

export function normalizeMonthFilter(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}$/.test(trimmed)) return null;
  return trimmed;
}

export function monthRange(month: string): { start: string; end: string } {
  const [yStr, mStr] = month.split('-');
  const year = Number(yStr);
  const m = Number(mStr);
  const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const mm = String(m).padStart(2, '0');
  return { start: `${year}-${mm}-01`, end: `${year}-${mm}-${String(lastDay).padStart(2, '0')}` };
}
