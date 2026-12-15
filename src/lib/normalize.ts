export const WITA_TIME_ZONE = 'Asia/Makassar' as const;
export const WITA_UTC_OFFSET_HOURS = 8 as const;

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDate(date: Date): boolean {
  return Number.isFinite(date.getTime());
}

/**
 * Normalizes a date-like input into a YYYY-MM-DD string in WITA (Asia/Makassar, UTC+8).
 * Accepts Date objects, ISO/date strings, or epoch milliseconds.
 * Returns null for empty/invalid inputs.
 */
export function normalizeDateToWitaIso(input: unknown): string | null {
  if (input === null || input === undefined || input === '') return null;

  if (input instanceof Date) {
    if (!isValidDate(input)) return null;
    return formatDateInTimeZone(input, WITA_TIME_ZONE);
  }

  if (typeof input === 'number') {
    const date = new Date(input);
    if (!isValidDate(date)) return null;
    return formatDateInTimeZone(date, WITA_TIME_ZONE);
  }

  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) return null;

    // Preserve plain calendar dates as-is (already a business date, no TZ drift).
    if (ISO_DATE_RE.test(trimmed)) return trimmed;

    // Handle common "YYYY-MM-DDTHH:mm:ss" without timezone by treating the date part as the business date.
    const datePrefix = trimmed.match(/^(\d{4}-\d{2}-\d{2})[T\s]/);
    if (datePrefix && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(trimmed)) {
      return datePrefix[1];
    }

    const parsed = new Date(trimmed);
    if (!isValidDate(parsed)) return null;
    return formatDateInTimeZone(parsed, WITA_TIME_ZONE);
  }

  return null;
}

function formatDateInTimeZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const get = (type: Intl.DateTimeFormatPartTypes): string =>
    parts.find((part) => part.type === type)?.value ?? '';

  const year = get('year');
  const month = get('month');
  const day = get('day');
  if (!year || !month || !day) {
    throw new Error(`[normalize] Failed to format date in timezone "${timeZone}".`);
  }
  return `${year}-${month}-${day}`;
}

/**
 * Normalizes numeric input (number or string) into a finite number.
 * Supports Indonesian-style "1.234,56" and US-style "1,234.56".
 * Returns fallback for null/undefined/empty/invalid values.
 */
export function normalizeNumber(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value !== 'string') return fallback;

  const raw = value.trim();
  if (!raw) return fallback;

  // Keep only digits, sign, separators.
  let cleaned = raw.replace(/[^\d,.\-+]/g, '');
  if (!cleaned || cleaned === '-' || cleaned === '+' || cleaned === '.' || cleaned === ',') {
    return fallback;
  }

  const hasDot = cleaned.includes('.');
  const hasComma = cleaned.includes(',');

  if (hasDot && hasComma) {
    // Use the last separator as decimal separator.
    const lastDot = cleaned.lastIndexOf('.');
    const lastComma = cleaned.lastIndexOf(',');
    if (lastComma > lastDot) {
      // Indonesian: 1.234,56
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // US: 1,234.56
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasComma) {
    // Single comma: treat as decimal separator when it looks like decimals, else as thousands.
    const parts = cleaned.split(',');
    if (parts.length === 2 && parts[1].length > 0 && parts[1].length <= 3) {
      cleaned = cleaned.replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasDot) {
    // Single dot: treat as decimal separator when it looks like decimals, else as thousands.
    const parts = cleaned.split('.');
    if (parts.length === 2 && parts[1].length > 0 && parts[1].length <= 3) {
      // keep dot
    } else {
      cleaned = cleaned.replace(/\./g, '');
    }
  }

  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function normalizeInteger(value: unknown, fallback = 0): number {
  const normalized = normalizeNumber(value, fallback);
  return Number.isFinite(normalized) ? Math.trunc(normalized) : fallback;
}
