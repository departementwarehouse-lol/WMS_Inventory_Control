export type HrWatchlistStatus = 'AKTIF' | 'SELESAI';

export const HR_WATCHLIST_STATUSES: HrWatchlistStatus[] = ['AKTIF', 'SELESAI'];

export function normalizeHrWatchlistStatus(value: unknown): HrWatchlistStatus | null {
  const s = String(value ?? '').trim().toUpperCase();
  if (s === 'AKTIF' || s === 'SELESAI') return s;
  return null;
}

export function normalizeHrWatchlistStatusFilter(value: unknown): 'AKTIF' | 'SELESAI' | 'ALL' {
  const s = String(value ?? '').trim().toUpperCase();
  if (s === 'AKTIF' || s === 'SELESAI') return s;
  return 'ALL';
}

export function normalizeHrWatchlistQuery(value: unknown): string {
  return String(value ?? '').trim();
}

export function normalizeKodeOutlet(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

export function normalizeTanggalMonitoring(value: unknown, fallbackTodayWita: string): string {
  const raw = String(value ?? '').trim();
  if (!raw) return fallbackTodayWita;
  // Accept YYYY-MM-DD only.
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return fallbackTodayWita;
}

export interface HrWatchlistPayloadInput {
  kodeOutlet?: unknown;
  namaOutlet?: unknown;
  kotaKab?: unknown;
  tanggalMonitoring?: unknown;
  statusPemantauan?: unknown;
  catatan?: unknown;
}

export interface NormalizedHrWatchlistCreatePayload {
  kodeOutlet: string;
  namaOutlet: string;
  kotaKab: string | null;
  tanggalMonitoring: string;
  statusPemantauan: HrWatchlistStatus;
  catatan: string | null;
}

export type HrWatchlistValidationResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

export function validateHrWatchlistCreatePayload(
  input: HrWatchlistPayloadInput,
  options: { fallbackTodayWita: string }
): HrWatchlistValidationResult<NormalizedHrWatchlistCreatePayload> {
  const kodeOutlet = normalizeKodeOutlet(input.kodeOutlet);
  if (!kodeOutlet) {
    return { ok: false, error: 'kodeOutlet wajib diisi.' };
  }
  if (kodeOutlet.length > 100) {
    return { ok: false, error: 'kodeOutlet terlalu panjang (maks. 100 karakter).' };
  }

  const namaOutlet = String(input.namaOutlet ?? '').trim();
  // namaOutlet may be empty here if caller will fill from master_outlet; caller should enforce final value.
  if (namaOutlet.length > 255) {
    return { ok: false, error: 'namaOutlet terlalu panjang (maks. 255 karakter).' };
  }

  const kotaKabRaw = String(input.kotaKab ?? '').trim();
  if (kotaKabRaw.length > 150) {
    return { ok: false, error: 'kotaKab terlalu panjang (maks. 150 karakter).' };
  }

  const statusPemantauan = normalizeHrWatchlistStatus(input.statusPemantauan) ?? 'AKTIF';
  const tanggalMonitoring = normalizeTanggalMonitoring(input.tanggalMonitoring, options.fallbackTodayWita);

  const catatanRaw = String(input.catatan ?? '').trim();
  const catatan = catatanRaw ? catatanRaw : null;

  return {
    ok: true,
    data: {
      kodeOutlet,
      namaOutlet,
      kotaKab: kotaKabRaw || null,
      tanggalMonitoring,
      statusPemantauan,
      catatan,
    },
  };
}

export interface NormalizedHrWatchlistPatchPayload {
  kodeOutlet: string;
  statusPemantauan?: HrWatchlistStatus;
  tanggalMonitoring?: string;
  catatan?: string | null;
}

export function validateHrWatchlistPatchPayload(
  input: HrWatchlistPayloadInput,
  options: { fallbackTodayWita: string }
): HrWatchlistValidationResult<NormalizedHrWatchlistPatchPayload> {
  const kodeOutlet = normalizeKodeOutlet(input.kodeOutlet);
  if (!kodeOutlet) {
    return { ok: false, error: 'kodeOutlet wajib diisi.' };
  }

  const data: NormalizedHrWatchlistPatchPayload = { kodeOutlet };
  let hasChange = false;

  if (input.statusPemantauan !== undefined) {
    const status = normalizeHrWatchlistStatus(input.statusPemantauan);
    if (!status) {
      return { ok: false, error: 'statusPemantauan tidak valid. Gunakan AKTIF atau SELESAI.' };
    }
    data.statusPemantauan = status;
    hasChange = true;
  }

  if (input.tanggalMonitoring !== undefined) {
    data.tanggalMonitoring = normalizeTanggalMonitoring(input.tanggalMonitoring, options.fallbackTodayWita);
    hasChange = true;
  }

  if (input.catatan !== undefined) {
    const catatanRaw = String(input.catatan ?? '').trim();
    data.catatan = catatanRaw ? catatanRaw : null;
    hasChange = true;
  }

  if (!hasChange) {
    return { ok: false, error: 'Tidak ada perubahan yang dikirim.' };
  }

  return { ok: true, data };
}

export interface HrWatchlistRowLike {
  kodeOutlet: string;
  namaOutlet: string;
  kotaKab?: string | null;
  catatan?: string | null;
  statusPemantauan: string;
}

export function matchesHrWatchlistQuery(row: HrWatchlistRowLike, q: string): boolean {
  const needle = q.trim().toLowerCase();
  if (!needle) return true;
  const haystacks = [row.kodeOutlet, row.namaOutlet, row.kotaKab ?? '', row.catatan ?? ''];
  return haystacks.some((v) => v.toLowerCase().includes(needle));
}

export function matchesHrWatchlistStatusFilter(row: HrWatchlistRowLike, filter: 'AKTIF' | 'SELESAI' | 'ALL'): boolean {
  if (filter === 'ALL') return true;
  return normalizeHrWatchlistStatus(row.statusPemantauan) === filter;
}

export function filterHrWatchlistRows<T extends HrWatchlistRowLike>(
  rows: T[],
  options: { q?: string; status?: 'AKTIF' | 'SELESAI' | 'ALL' }
): T[] {
  const q = normalizeHrWatchlistQuery(options.q ?? '');
  const status = options.status ?? 'ALL';
  return rows.filter((row) => matchesHrWatchlistStatusFilter(row, status) && matchesHrWatchlistQuery(row, q));
}

