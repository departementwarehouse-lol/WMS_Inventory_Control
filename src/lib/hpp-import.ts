export const HPP_IMPORT_MAX = 999_999_999_999_999.99;

export const HPP_IMPORT_HEADERS = ['kode_barang', 'nama_barang', 'hpp_satuan'] as const;

const KODE_ALIASES = ['kodebarang', 'sku', 'kode'];
const NAMA_ALIASES = ['namabarang', 'nama'];
const HPP_ALIASES = ['hppsatuan', 'hpp', 'hargapokok', 'hargapokokpersatuan'];

export function normalizeHppImportKey(key: unknown): string {
  return String(key ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function findField(row: Record<string, unknown>, aliases: string[]): unknown {
  for (const [key, value] of Object.entries(row)) {
    if (aliases.includes(normalizeHppImportKey(key))) return value;
  }
  return undefined;
}

export type HppImportFields = {
  kodeBarang: string;
  namaBarang: string;
  hppRaw: unknown;
};

/**
 * Mengambil kolom kode_barang, nama_barang, dan hpp_satuan dari satu baris
 * dengan pencocokan nama kolom case-insensitive beserta alias umum.
 */
export function extractHppImportFields(row: Record<string, unknown> | null | undefined): HppImportFields {
  const safeRow = row && typeof row === 'object' ? row : {};
  const kodeRaw = findField(safeRow, KODE_ALIASES);
  const namaRaw = findField(safeRow, NAMA_ALIASES);
  const hppRaw = findField(safeRow, HPP_ALIASES);
  return {
    kodeBarang: kodeRaw === undefined || kodeRaw === null ? '' : String(kodeRaw).trim(),
    namaBarang: namaRaw === undefined || namaRaw === null ? '' : String(namaRaw).trim(),
    hppRaw,
  };
}

/**
 * Parse nilai HPP dari angka atau string (format Indonesia/US, boleh berawalan "Rp").
 * Mengembalikan null bila kosong, bukan angka, negatif, atau melebihi batas numeric(18,2).
 */
export function parseHppImportValue(value: unknown): number | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0 || value > HPP_IMPORT_MAX) return null;
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }
  let raw = String(value ?? '').trim();
  if (!raw) return null;
  raw = raw.replace(/rp\.?/gi, '').replace(/\s+/g, '');
  if (!raw) return null;
  if (raw.startsWith('-') || /^\(.*\)$/.test(raw)) return null;

  let cleaned = raw.replace(/[^\d,.\-]/g, '');
  if (!cleaned || cleaned.includes('-')) return null;

  const hasDot = cleaned.includes('.');
  const hasComma = cleaned.includes(',');
  if (hasDot && hasComma) {
    const lastDot = cleaned.lastIndexOf('.');
    const lastComma = cleaned.lastIndexOf(',');
    if (lastComma > lastDot) {
      // Format Indonesia: 1.234,56
      cleaned = cleaned.replace(/\./g, '').replace(/,/g, '.');
    } else {
      // Format US: 1,234.56
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (hasDot) {
    // 1.234 / 1.234.567 -> pemisah ribuan; selain pola itu dianggap desimal.
    if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) cleaned = cleaned.replace(/\./g, '');
  } else if (hasComma) {
    if (/^\d{1,3}(,\d{3})+$/.test(cleaned)) cleaned = cleaned.replace(/,/g, '');
    else if (cleaned.split(',').length === 2) cleaned = cleaned.replace(/,/g, '.');
    else cleaned = cleaned.replace(/,/g, '');
  }

  if (!/^\d+(\.\d+)?$/.test(cleaned)) return null;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > HPP_IMPORT_MAX) return null;
  return Math.round((parsed + Number.EPSILON) * 100) / 100;
}
