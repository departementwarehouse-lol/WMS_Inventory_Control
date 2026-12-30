import { inArray, or, sql } from 'drizzle-orm';
import type { dbMaster } from '@/db';
import { leadTimeOutlet, masterOutlet } from '@/db/schema/master';

type MasterDb = typeof dbMaster;

export type ResolvedOutletLeadTime = {
  kodeOutlet: string;
  namaOutlet: string;
  leadTimeHari: number | null;
  foundInMaster: boolean;
};

export type OutletLookupInput =
  | string
  | null
  | undefined
  | { kodeOutlet?: string | null; namaOutlet?: string | null };

export type MasterOutletRecord = {
  kodeOutlet: string;
  namaOutlet: string;
};

export type LeadTimeOutletRecord = {
  kodeOutlet: string;
  namaOutlet?: string | null;
  leadTimeHari: number | null;
};

/** Normalisasi kunci outlet: trim + uppercase. */
export function normalizeOutletKey(value: unknown): string {
  return String(value ?? '').trim().toUpperCase();
}

function extractOutletTokens(rawOutlets: OutletLookupInput[]): Array<{ key: string; display: string }> {
  const tokens: Array<{ key: string; display: string }> = [];
  const seen = new Set<string>();
  const add = (value: unknown) => {
    const display = String(value ?? '').trim();
    const key = normalizeOutletKey(display);
    if (!key || seen.has(key)) return;
    seen.add(key);
    tokens.push({ key, display });
  };
  for (const raw of rawOutlets) {
    if (raw && typeof raw === 'object') {
      add(raw.kodeOutlet);
      add(raw.namaOutlet);
    } else {
      add(raw);
    }
  }
  return tokens;
}

/**
 * Bangun map resolusi outlet -> lead time dari data master yang sudah diambil.
 * Pencocokan: kode_outlet (upper+trim) lebih dulu, lalu fallback nama_outlet (upper+trim).
 * Map dikembalikan dengan key normalizeOutletKey(input).
 */
export function buildOutletLeadTimeMap(
  rawOutlets: OutletLookupInput[],
  masterOutlets: MasterOutletRecord[],
  leadTimes: LeadTimeOutletRecord[]
): Map<string, ResolvedOutletLeadTime> {
  const masterByCode = new Map<string, MasterOutletRecord>();
  const masterByName = new Map<string, MasterOutletRecord>();
  for (const m of masterOutlets) {
    const kodeKey = normalizeOutletKey(m.kodeOutlet);
    if (kodeKey) masterByCode.set(kodeKey, m);
    const namaKey = normalizeOutletKey(m.namaOutlet);
    if (namaKey && !masterByName.has(namaKey)) masterByName.set(namaKey, m);
  }

  const leadByCode = new Map<string, LeadTimeOutletRecord>();
  const leadByName = new Map<string, LeadTimeOutletRecord>();
  for (const l of leadTimes) {
    const kodeKey = normalizeOutletKey(l.kodeOutlet);
    if (kodeKey) leadByCode.set(kodeKey, l);
    const namaKey = normalizeOutletKey(l.namaOutlet);
    if (namaKey && !leadByName.has(namaKey)) leadByName.set(namaKey, l);
  }

  const result = new Map<string, ResolvedOutletLeadTime>();
  for (const token of extractOutletTokens(rawOutlets)) {
    const master = masterByCode.get(token.key) ?? masterByName.get(token.key) ?? null;
    const lead =
      (master ? leadByCode.get(normalizeOutletKey(master.kodeOutlet)) : undefined) ??
      (master ? leadByName.get(normalizeOutletKey(master.namaOutlet)) : undefined) ??
      leadByCode.get(token.key) ??
      leadByName.get(token.key) ??
      null;

    const rawLead = lead?.leadTimeHari;
    const leadTimeHari =
      rawLead === null || rawLead === undefined || !Number.isFinite(Number(rawLead))
        ? null
        : Number(rawLead);

    const kodeOutlet = String(master?.kodeOutlet ?? lead?.kodeOutlet ?? token.display).trim() || token.display;
    const namaOutlet = String(master?.namaOutlet ?? lead?.namaOutlet ?? token.display).trim() || token.display;

    result.set(token.key, {
      kodeOutlet,
      namaOutlet,
      leadTimeHari,
      foundInMaster: Boolean(master),
    });
  }
  return result;
}

/**
 * Ambil master_outlet & lead_time_outlet dari DB_MASTER lalu resolusi semua raw outlet.
 * Query memakai upper(trim(...)) agar tidak sensitif huruf besar/kecil maupun spasi.
 */
export async function resolveOutletsAndLeadTimes(
  db: MasterDb,
  rawOutlets: OutletLookupInput[]
): Promise<Map<string, ResolvedOutletLeadTime>> {
  const tokens = extractOutletTokens(rawOutlets);
  if (tokens.length === 0) return new Map();

  const rawKeys = tokens.map((t) => t.key);

  const masterConditions = [
    inArray(sql<string>`upper(trim(${masterOutlet.kodeOutlet}))`, rawKeys),
    inArray(sql<string>`upper(trim(${masterOutlet.namaOutlet}))`, rawKeys),
  ];
  const masterRows = await db
    .select({ kodeOutlet: masterOutlet.kodeOutlet, namaOutlet: masterOutlet.namaOutlet })
    .from(masterOutlet)
    .where(or(...masterConditions));

  const lookupKeys = new Set<string>(rawKeys);
  for (const m of masterRows) {
    const kodeKey = normalizeOutletKey(m.kodeOutlet);
    if (kodeKey) lookupKeys.add(kodeKey);
    const namaKey = normalizeOutletKey(m.namaOutlet);
    if (namaKey) lookupKeys.add(namaKey);
  }
  const lookupKeyList = Array.from(lookupKeys);

  const leadConditions = [
    inArray(sql<string>`upper(trim(${leadTimeOutlet.kodeOutlet}))`, lookupKeyList),
    inArray(sql<string>`upper(trim(${leadTimeOutlet.namaOutlet}))`, lookupKeyList),
  ];
  const leadRows = await db
    .select({
      kodeOutlet: leadTimeOutlet.kodeOutlet,
      namaOutlet: leadTimeOutlet.namaOutlet,
      leadTimeHari: leadTimeOutlet.leadTimeHari,
    })
    .from(leadTimeOutlet)
    .where(or(...leadConditions));

  return buildOutletLeadTimeMap(rawOutlets, masterRows, leadRows);
}

/** Cari hasil resolusi dari map: prioritaskan kodeOutlet, lalu fallback namaOutlet. */
export function findResolvedOutlet(
  map: Map<string, ResolvedOutletLeadTime>,
  kodeOutlet?: unknown,
  namaOutlet?: unknown
): ResolvedOutletLeadTime | null {
  const kodeKey = normalizeOutletKey(kodeOutlet);
  if (kodeKey) {
    const byCode = map.get(kodeKey);
    if (byCode) return byCode;
  }
  const namaKey = normalizeOutletKey(namaOutlet);
  if (namaKey) {
    const byName = map.get(namaKey);
    if (byName) return byName;
  }
  return null;
}
