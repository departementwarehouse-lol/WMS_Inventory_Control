import { normalizeDateToWitaIso } from './normalize';

export type StockStatus = 'AMAN' | 'MENIPIS' | 'HABIS' | 'MINUS';

export type OutboundStatus = 'DRAFT' | 'PICKED' | 'DISPATCHED' | 'DELIVERED' | 'CANCELLED';

export const OUTBOUND_STATUS_FLOW: OutboundStatus[] = [
  'DRAFT',
  'PICKED',
  'DISPATCHED',
  'DELIVERED',
];

// Status outbound yang dianggap stok benar-benar keluar gudang.
// DRAFT dan CANCELLED tidak memotong stok.
export const OUTBOUND_DEDUCT_STATUSES: OutboundStatus[] = ['PICKED', 'DISPATCHED', 'DELIVERED'];

// Status inbound yang dihitung sebagai stok masuk (qty lolos QC).
// Kompatibel dengan data lama (PASSED default) dan variasi putaway.
export const INBOUND_ACCEPTED_STATUSES = ['PASSED', 'RECEIVED', 'PUTAWAY_COMPLETED', 'PUTAWAY COMPLETED'] as const;

export function normalizeInboundStatus(value: unknown): string {
  return String(value ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
}

export function isInboundAcceptedStatus(value: unknown): boolean {
  const s = normalizeInboundStatus(value);
  return s === 'PASSED' || s === 'RECEIVED' || s === 'PUTAWAY_COMPLETED' || s === 'PUTAWAY COMPLETED';
}

export function isOutboundDeductStatus(value: unknown): boolean {
  const s = String(value ?? '').trim().toUpperCase();
  return s === 'PICKED' || s === 'DISPATCHED' || s === 'DELIVERED';
}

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
  if (saldo < 0) return 'MINUS';
  if (saldo === 0) return 'HABIS';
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

/**
 * Adds calendar days to an ISO date (YYYY-MM-DD) and returns ISO date.
 * Returns null for invalid input.
 */
export function addDaysToIsoDate(dateIso: string, days: number): string | null {
  const ms = parseIsoDateToUtcMs(dateIso);
  if (ms === null || !Number.isFinite(days)) return null;
  const next = new Date(ms + Math.round(days) * 86_400_000);
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, '0');
  const d = String(next.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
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

export function isIsoDateString(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!m) return false;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return dt.getUTCFullYear() === Number(m[1]) && dt.getUTCMonth() === Number(m[2]) - 1 && dt.getUTCDate() === Number(m[3]);
}

export function normalizeDateRange(input: { month?: string | null; from?: string | null; to?: string | null }, fallbackMonth: string): { month: string; from: string; to: string } | null {
  const month = normalizeMonthFilter(input.month) || fallbackMonth;
  const range = monthRange(month);
  const fromRaw = typeof input.from === 'string' ? input.from.trim() : '';
  const toRaw = typeof input.to === 'string' ? input.to.trim() : '';
  const from = fromRaw ? fromRaw : range.start;
  const to = toRaw ? toRaw : range.end;
  if (!isIsoDateString(from) || !isIsoDateString(to)) return null;
  if (from > to) return null;
  return { month, from, to };
}
