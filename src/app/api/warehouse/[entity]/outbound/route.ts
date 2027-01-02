import { and, desc, eq, gte, gt, ilike, inArray, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbMaster } from '@/db';
import { inboundLog, masterBarang, outboundLog, stockOpname } from '@/db/schema/warehouse';
import {
  findResolvedOutlet,
  normalizeOutletKey,
  resolveOutletsAndLeadTimes,
  type ResolvedOutletLeadTime,
} from '@/lib/lead-time-resolver';
import {
  autoRegisterOutletAndLeadTime,
  classifyOutletCategory,
  type AutoRegisterOutletResult,
} from '@/lib/outlet-auto-register';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import {
  addDaysToIsoDate,
  canTransitionOutboundStatus,
  computeSelisihHari,
  computeStockSaldo,
  getTodayWitaIso,
  isIsoDateString,
  monthRange,
  normalizeMonthFilter,
  type OutboundStatus,
} from '@/lib/warehouse';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';
import { dismissOutboundSyncWarnings, getOutboundSyncWarnings } from '@/lib/outbound-sync-warnings';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function normalizeStatus(value: unknown): OutboundStatus | null {
  const s = String(value ?? '').trim().toUpperCase();
  const allowed: OutboundStatus[] = ['DRAFT', 'PICKED', 'DISPATCHED', 'DELIVERED', 'CANCELLED'];
  return (allowed as string[]).includes(s) ? (s as OutboundStatus) : null;
}

function isViewer(role: unknown): boolean {
  return String(role ?? '').trim().toUpperCase() === 'VIEWER';
}

function isManagerRole(role: unknown): boolean {
  return ['SPV', 'SUPERVISOR', 'HOD'].includes(String(role ?? '').trim().toUpperCase());
}

function isCanonicalOutletCode(value: string): boolean {
  return /^(ANM|CST)-\d+$/i.test(String(value ?? '').trim());
}

function looksLikeOutletCode(value: string): boolean {
  const s = String(value ?? '').trim();
  if (!s) return false;
  if (isCanonicalOutletCode(s)) return true;
  return !/\s/.test(s) && /[0-9]/.test(s) && /^[A-Z0-9._/-]+$/.test(s);
}

/**
 * Pilih token outlet mentah untuk didaftarkan ke master:
 * - nama yang lebih deskriptif diutamakan (mis. ANEMONE... atau nama panjang),
 * - kode non-kanonik dipertahankan bila nama kosong / hanya kode,
 * - kode kanonik (ANM-/CST-) yang belum ada di master fallback ke nama.
 */
function chooseSyncOutletRaw(kodeOutlet: string, namaOutlet: string): string {
  const kode = String(kodeOutlet ?? '').trim();
  const nama = String(namaOutlet ?? '').trim();
  if (!kode) return nama;
  if (!nama) return kode;

  const kodeAnemone = kode.toUpperCase().startsWith('ANEMONE');
  const namaAnemone = nama.toUpperCase().startsWith('ANEMONE');
  if (namaAnemone && !kodeAnemone) return nama;
  if (kodeAnemone && !namaAnemone) return kode;

  if (isCanonicalOutletCode(kode)) return isCanonicalOutletCode(nama) ? kode : nama;
  if (isCanonicalOutletCode(nama)) return kode;

  if (looksLikeOutletCode(kode) && !looksLikeOutletCode(nama)) return nama;
  if (looksLikeOutletCode(nama) && !looksLikeOutletCode(kode)) return kode;

  return nama.length > kode.length ? nama : kode;
}

function findMasterResolved(
  map: Map<string, ResolvedOutletLeadTime>,
  kodeOutlet: string,
  namaOutlet: string
): ResolvedOutletLeadTime | null {
  const tryKey = (value: string): ResolvedOutletLeadTime | null => {
    const key = normalizeOutletKey(value);
    if (!key) return null;
    const found = map.get(key);
    return found?.foundInMaster ? found : null;
  };
  return tryKey(kodeOutlet) ?? tryKey(namaOutlet);
}

function validateBuktiResiUrl(value: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  const raw = String(value ?? '').trim();
  if (!raw) return { ok: true, value: null };
  if (/^https:\/\//i.test(raw)) return { ok: true, value: raw };
  const m = /^data:(image\/(?:png|jpeg|jpg|webp)|application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/i.exec(raw);
  if (!m) return { ok: false, error: 'Bukti resi harus https://, data:image/(png|jpeg|jpg|webp);base64, atau data:application/pdf;base64.' };
  const base64 = m[2].replace(/\s/g, '');
  const padding = (base64.match(/=+$/) || [''])[0].length;
  const bytes = Math.floor((base64.length * 3) / 4) - padding;
  if (bytes > 2 * 1024 * 1024) return { ok: false, error: 'Ukuran bukti resi maksimal 2 MB.' };
  return { ok: true, value: raw };
}

const INBOUND_ACCEPTED_SQL = sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'RECEIVED', 'PUTAWAY COMPLETED')`;
const OUTBOUND_DEDUCTED_SQL = sql`upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED', 'DELIVERED')`;

type OtdFilter = 'ON_TIME' | 'DELAY';

function parseOtdFilter(value: unknown): { ok: true; value: OtdFilter | null } | { ok: false } {
  const raw = String(value ?? '').trim().toUpperCase();
  if (!raw || raw === 'ALL') return { ok: true, value: null };
  if (raw === 'ON_TIME' || raw === 'DELAY') return { ok: true, value: raw };
  return { ok: false };
}

/**
 * Filter OTD konsisten dengan KPI:
 * - ON_TIME: DO DELIVERED dengan selisih_hari <= 0.
 * - DELAY: DO DELIVERED dengan selisih_hari > 0, ATAU DO aktif (belum delivered/cancelled)
 *   yang sudah melewati target tiba = tanggal_order + lead_time_hari (hari ini WITA).
 */
function buildOtdCondition(otd: OtdFilter) {
  const delivered = sql`upper(trim(${outboundLog.status})) = 'DELIVERED'`;
  if (otd === 'ON_TIME') {
    return and(delivered, lte(outboundLog.selisihHari, 0));
  }
  const todayWita = getTodayWitaIso();
  return or(
    and(delivered, gt(outboundLog.selisihHari, 0)),
    and(
      sql`upper(trim(${outboundLog.status})) not in ('DELIVERED', 'CANCELLED')`,
      sql`${outboundLog.leadTimeHari} is not null`,
      sql`(${outboundLog.tanggalOrder}::date + ${outboundLog.leadTimeHari}) < ${todayWita}::date`
    )
  );
}

async function getCurrentSaldo(db: any, kodeBarang: string): Promise<number> {
  const [barangRows, inboundAgg, outboundAgg, opnameAgg] = await Promise.all([
    db.select({ stokAwal: masterBarang.stokAwal }).from(masterBarang).where(eq(masterBarang.kodeBarang, kodeBarang)).limit(1),
    db.select({ total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` }).from(inboundLog).where(and(eq(inboundLog.kodeBarang, kodeBarang), INBOUND_ACCEPTED_SQL)),
    db.select({ total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog).where(and(eq(outboundLog.kodeBarang, kodeBarang), OUTBOUND_DEDUCTED_SQL)),
    db.select({ total: sql<string>`coalesce(sum(${stockOpname.selisih}), 0)` }).from(stockOpname).where(and(eq(stockOpname.kodeBarang, kodeBarang), sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'`)),
  ]);
  const stokAwal = toNum(barangRows[0]?.stokAwal);
  const totalInbound = toNum(inboundAgg[0]?.total);
  const totalOutbound = toNum(outboundAgg[0]?.total);
  const penyesuaian = toNum(opnameAgg[0]?.total);
  return computeStockSaldo({
    stokAwal,
    totalInboundLolosQc: totalInbound,
    totalOutboundNonCancelled: totalOutbound,
    penyesuaianOpnameApproved: penyesuaian,
  });
}

function daysBetweenIso(fromIso: string | null | undefined, toIso: string): number {
  const fromRaw = String(fromIso ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromRaw)) return 0;
  const from = Date.parse(`${fromRaw}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.max(0, Math.floor((to - from) / 86400000));
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;

    const url = new URL(request.url);
    const month = normalizeMonthFilter(url.searchParams.get('month'));
    const q = (url.searchParams.get('q') || '').trim();
    const statusFilter = normalizeStatus(url.searchParams.get('status'));

    const fromRaw = (url.searchParams.get('from') || '').trim();
    const toRaw = (url.searchParams.get('to') || '').trim();
    if (fromRaw && !isIsoDateString(fromRaw)) return jsonError('Parameter from tidak valid. Gunakan YYYY-MM-DD.');
    if (toRaw && !isIsoDateString(toRaw)) return jsonError('Parameter to tidak valid. Gunakan YYYY-MM-DD.');
    if (fromRaw && toRaw && fromRaw > toRaw) return jsonError('Parameter tanggal tidak valid (from harus <= to).');

    const allDates = String(url.searchParams.get('allDates') || '').toLowerCase() === 'true';
    // allDates hanya melepas filter month bila from/to tidak diisi.
    const monthBounds = month && !(allDates && !fromRaw && !toRaw) ? monthRange(month) : null;
    const start = fromRaw || monthBounds?.start || null;
    const end = toRaw || monthBounds?.end || null;

    const pageRaw = Math.trunc(Number(url.searchParams.get('page') || 1));
    const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
    const sizeRaw = Math.trunc(Number(url.searchParams.get('pageSize') || 10));
    const pageSize = Number.isFinite(sizeRaw) && sizeRaw > 0 ? Math.min(50, sizeRaw) : 10;

    const otdParsed = parseOtdFilter(url.searchParams.get('otd'));
    if (!otdParsed.ok) return jsonError('Parameter otd tidak valid. Gunakan ALL, ON_TIME, atau DELAY.');
    const otdFilter = otdParsed.value;

    // Filter tanggal dipakai untuk rows DAN agregat (counts/KPI) agar badge akurat.
    const dateConditions = [] as any[];
    if (start) dateConditions.push(gte(outboundLog.tanggalOrder, start));
    if (end) dateConditions.push(lte(outboundLog.tanggalOrder, end));
    const dateWhere = dateConditions.length > 0 ? and(...dateConditions) : undefined;

    const conditions = [...dateConditions];
    if (statusFilter) conditions.push(eq(outboundLog.status, statusFilter));
    if (otdFilter) conditions.push(buildOtdCondition(otdFilter));
    if (q) {
      const like = `%${q}%`;
      conditions.push(or(ilike(outboundLog.noDo, like), ilike(outboundLog.namaOutlet, like), ilike(outboundLog.kodeOutlet, like), ilike(outboundLog.kodeBarang, like), ilike(outboundLog.namaBarang, like)));
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Mode ringan: kembalikan semua ID baris yang cocok dengan filter (untuk "Pilih semua hasil filter" di UI).
    const idsOnly = String(url.searchParams.get('idsOnly') || '').toLowerCase() === 'true';
    if (idsOnly) {
      const idRows = await db.select({ id: outboundLog.id }).from(outboundLog).where(whereClause).orderBy(desc(outboundLog.id));
      return NextResponse.json({ ok: true, entity, ids: idRows.map((r) => r.id), total: idRows.length });
    }

    // Subquery per No DO untuk OTD: MAX(selisih_hari) tiap DO berstatus DELIVERED.
    const deliveredGroup = db
      .select({
        noDo: outboundLog.noDo,
        maxSelisih: sql<number | null>`max(${outboundLog.selisihHari})`.as('max_selisih'),
      })
      .from(outboundLog)
      .where(and(dateWhere, sql`upper(trim(${outboundLog.status})) = 'DELIVERED'`))
      .groupBy(outboundLog.noDo)
      .as('delivered_group');

    const [totalRows, pageGroups, statusGroups, kpiRows, otdRows, progressRows, pickingAgg, dispatchAgg] = await Promise.all([
      // Total grup No DO unik yang cocok dengan seluruh filter.
      db.select({ total: sql<number>`count(distinct ${outboundLog.noDo})::int` }).from(outboundLog).where(whereClause),
      // Daftar No DO untuk halaman ini (distinct, urut MAX(tanggal_order) DESC, no_do DESC).
      db.select({ noDo: outboundLog.noDo })
        .from(outboundLog)
        .where(whereClause)
        .groupBy(outboundLog.noDo)
        .orderBy(sql`max(${outboundLog.tanggalOrder}) desc`, desc(outboundLog.noDo))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      // Counts per status dalam No DO unik (tanpa status/q/otd) agar badge semua tab akurat.
      db
        .select({ status: outboundLog.status, total: sql<number>`count(distinct ${outboundLog.noDo})::int` })
        .from(outboundLog)
        .where(dateWhere)
        .groupBy(outboundLog.status),
      db
        .select({ totalOrder: sql<number>`count(distinct ${outboundLog.noDo})::int` })
        .from(outboundLog)
        .where(dateWhere),
      db
        .select({
          otdOnTime: sql<number>`(count(*) filter (where ${deliveredGroup.maxSelisih} <= 0))::int`,
          otdDelay: sql<number>`(count(*) filter (where ${deliveredGroup.maxSelisih} > 0))::int`,
        })
        .from(deliveredGroup),
      // KPI penyelesaian DO/PO: No DO unik per kelompok status (tanpa double count baris multi-item).
      db
        .select({
          selesai: sql<number>`(count(distinct ${outboundLog.noDo}) filter (where upper(trim(${outboundLog.status})) = 'DELIVERED'))::int`,
          aktif: sql<number>`(count(distinct ${outboundLog.noDo}) filter (where upper(trim(${outboundLog.status})) in ('DRAFT', 'PICKED', 'DISPATCHED')))::int`,
        })
        .from(outboundLog)
        .where(dateWhere),
      // Agregat ringan khusus KPI menu Picking (status PICKED, rentang tanggal aktif).
      db
        .select({
          totalQty: sql<string>`coalesce(sum(${outboundLog.qty}), 0)`,
          oldestDate: sql<string | null>`min(coalesce(nullif(trim(${outboundLog.tanggalPick}), ''), ${outboundLog.tanggalOrder}))`,
        })
        .from(outboundLog)
        .where(and(dateWhere, sql`upper(trim(${outboundLog.status})) = 'PICKED'`)),
      // Agregat ringan khusus KPI menu Dispatch (status DISPATCHED, rentang tanggal aktif).
      db
        .select({
          withResi: sql<number>`(count(distinct ${outboundLog.noDo}) filter (where ${outboundLog.noResi} is not null and trim(${outboundLog.noResi}) <> ''))::int`,
          withoutResi: sql<number>`(count(distinct ${outboundLog.noDo}) filter (where ${outboundLog.noResi} is null or trim(${outboundLog.noResi}) = ''))::int`,
          expeditionCount: sql<number>`(count(distinct ${outboundLog.ekspedisi}) filter (where ${outboundLog.ekspedisi} is not null and trim(${outboundLog.ekspedisi}) <> ''))::int`,
        })
        .from(outboundLog)
        .where(and(dateWhere, sql`upper(trim(${outboundLog.status})) = 'DISPATCHED'`)),
    ]);

    // Ambil SELURUH line item untuk No DO di halaman ini agar tidak ada DO terpotong.
    const pageNoDos = pageGroups.map((g) => g.noDo);
    const rows = pageNoDos.length === 0 ? [] : await db
      .select({
        id: outboundLog.id,
        noDo: outboundLog.noDo,
        tanggalOrder: outboundLog.tanggalOrder,
        tanggalPick: outboundLog.tanggalPick,
        tanggalDispatch: outboundLog.tanggalDispatch,
        tglAktualTiba: outboundLog.tglAktualTiba,
        kodeOutlet: outboundLog.kodeOutlet,
        namaOutlet: outboundLog.namaOutlet,
        kodeBarang: outboundLog.kodeBarang,
        namaBarang: outboundLog.namaBarang,
        qty: outboundLog.qty,
        status: outboundLog.status,
        ekspedisi: outboundLog.ekspedisi,
        noResi: outboundLog.noResi,
        buktiResiUrl: outboundLog.buktiResiUrl,
        leadTimeHari: outboundLog.leadTimeHari,
        selisihHari: outboundLog.selisihHari,
        pic: outboundLog.pic,
        catatan: outboundLog.catatan,
      })
      .from(outboundLog)
      .where(inArray(outboundLog.noDo, pageNoDos))
      .orderBy(desc(outboundLog.tanggalOrder), desc(outboundLog.id));

    const counts = { DRAFT: 0, PICKED: 0, DISPATCHED: 0, DELIVERED: 0, CANCELLED: 0, ALL: 0 };
    for (const g of statusGroups) {
      const key = String(g.status || '').toUpperCase();
      const total = toNum(g.total);
      if (key === 'DRAFT' || key === 'PICKED' || key === 'DISPATCHED' || key === 'DELIVERED' || key === 'CANCELLED') {
        counts[key] += total;
      }
    }
    // ALL = No DO unik total (bukan penjumlahan per status, karena 1 DO bisa punya status campuran).
    const totalOrderUnique = toNum(kpiRows[0]?.totalOrder);
    counts.ALL = totalOrderUnique;

    const otdRow = otdRows[0];
    const otdOnTime = toNum(otdRow?.otdOnTime);
    const otdDelay = toNum(otdRow?.otdDelay);
    const otdDenom = otdOnTime + otdDelay;
    const otdPercent = otdDenom > 0 ? Math.round((otdOnTime / otdDenom) * 100) : 0;
    const selesai = toNum(progressRows[0]?.selesai);
    const aktif = toNum(progressRows[0]?.aktif);
    const persenSelesai = totalOrderUnique > 0 ? Math.round((selesai / totalOrderUnique) * 10000) / 100 : 0;
    const pickingAggRow = pickingAgg[0];
    const dispatchAggRow = dispatchAgg[0];
    const todayWita = getTodayWitaIso();
    const kpi = {
      totalOrder: totalOrderUnique,
      dalamProses: counts.PICKED + counts.DISPATCHED,
      sudahTerkirim: counts.DELIVERED,
      otdOnTime,
      otdDelay,
      otdPercent,
      selesai,
      aktif,
      persenSelesai,
      tepatWaktu: otdOnTime,
      terlambat: otdDelay,
      pickingTotalQty: toNum(pickingAggRow?.totalQty),
      pickingOldestDays: daysBetweenIso(pickingAggRow?.oldestDate, todayWita),
      dispatchWithResi: toNum(dispatchAggRow?.withResi),
      dispatchWithoutResi: toNum(dispatchAggRow?.withoutResi),
      dispatchExpeditionCount: toNum(dispatchAggRow?.expeditionCount),
    };

    const totalGroups = toNum(totalRows[0]?.total);
    const totalPages = Math.max(1, Math.ceil(totalGroups / pageSize));

    // Overlay leadTimeHari dari Master Lead Time (lead_time_outlet) dengan resolusi ternormalisasi:
    // cocokkan kode_outlet (upper+trim) lalu fallback nama_outlet, agar baris lama ikut terisi.
    const outletLookupTokens = rows.flatMap((r) => [r.kodeOutlet, r.namaOutlet]);
    const resolvedOutlets = await resolveOutletsAndLeadTimes(dbMaster, outletLookupTokens);

    const syncWarnings = isManagerRole(session.role) ? await getOutboundSyncWarnings(entity) : null;

    return NextResponse.json({
      ok: true,
      entity,
      filters: { month, from: start, to: end, q, status: statusFilter, otd: otdFilter, allDates },
      pagination: { page, pageSize, totalGroups, totalPages },
      kpi,
      counts,
      syncWarnings,
      rows: rows.map((r) => {
        const resolved = findResolvedOutlet(resolvedOutlets, r.kodeOutlet, r.namaOutlet);
        const storedLead = r.leadTimeHari === null || r.leadTimeHari === undefined ? null : Number(r.leadTimeHari);
        const effectiveLead = resolved?.leadTimeHari ?? storedLead ?? null;
        return {
          ...r,
          kodeOutlet: resolved?.kodeOutlet ?? r.kodeOutlet,
          namaOutlet: resolved?.namaOutlet ?? r.namaOutlet,
          qty: toNum(r.qty),
          leadTimeHari: effectiveLead,
        };
      }),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal memuat data outbound.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (isViewer(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat membuat DO.', 403);

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const noDo = String(body.noDo ?? '').trim();
    const kodeOutlet = String(body.kodeOutlet ?? '').trim();
    const kodeBarang = String(body.kodeBarang ?? '').trim();
    const qty = normalizeNumber(body.qty, NaN);
    const tanggalOrder = normalizeDateToWitaIso(body.tanggalOrder) || getTodayWitaIso();
    const ekspedisi = String(body.ekspedisi ?? '').trim() || null;
    const catatan = String(body.catatan ?? '').trim() || null;

    if (!noDo) return jsonError('noDo wajib diisi.');
    if (!kodeOutlet) return jsonError('kodeOutlet wajib diisi.');
    if (!kodeBarang) return jsonError('kodeBarang wajib diisi.');
    if (!Number.isFinite(qty) || qty <= 0) return jsonError('qty harus lebih dari 0.');

    const [skuRows, resolvedOutlets] = await Promise.all([
      db.select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang, aktif: masterBarang.aktif }).from(masterBarang).where(eq(masterBarang.kodeBarang, kodeBarang)).limit(1),
      resolveOutletsAndLeadTimes(dbMaster, [kodeOutlet]),
    ]);

    const sku = skuRows[0];
    if (!sku) return jsonError(`SKU ${kodeBarang} tidak ditemukan di master_barang ${entity}.`, 404);
    if (!sku.aktif) return jsonError(`SKU ${kodeBarang} tidak aktif.`);

    const saldo = await getCurrentSaldo(db, kodeBarang);
    if (qty > saldo) {
      return jsonError(`Stok tidak cukup untuk ${kodeBarang}. Saldo: ${saldo}, diminta: ${qty}.`, 409);
    }

    const resolvedOutlet = findResolvedOutlet(resolvedOutlets, kodeOutlet);
    const outletFound = Boolean(resolvedOutlet?.foundInMaster);
    const autoRegistered = outletFound
      ? null
      : await autoRegisterOutletAndLeadTime(dbMaster, {
          entity,
          rawOutlet: kodeOutlet,
          kotaKab: typeof body.kotaKab === 'string' ? body.kotaKab : null,
          provinsi: typeof body.provinsi === 'string' ? body.provinsi : null,
        });
    const canonicalKodeOutlet = autoRegistered?.kodeOutlet || resolvedOutlet?.kodeOutlet || kodeOutlet;
    const bodyNamaOutlet = String(body.namaOutlet ?? '').trim();
    const namaOutlet =
      (outletFound ? resolvedOutlet?.namaOutlet : '') ||
      autoRegistered?.namaOutlet ||
      bodyNamaOutlet ||
      resolvedOutlet?.namaOutlet ||
      canonicalKodeOutlet;
    const manualLeadRaw = body.leadTimeHari;
    const manualLead =
      manualLeadRaw !== undefined &&
      manualLeadRaw !== null &&
      String(manualLeadRaw).trim() !== '' &&
      Number.isFinite(Number(manualLeadRaw))
        ? Number(manualLeadRaw)
        : null;
    const leadTimeHari = resolvedOutlet?.leadTimeHari ?? autoRegistered?.leadTimeHari ?? manualLead ?? null;
    const namaBarang = String(body.namaBarang ?? '').trim() || sku.namaBarang;
    const pic = session.namaLengkap || session.username;
    const inserted = await db.insert(outboundLog).values({
      noDo,
      tanggalOrder,
      kodeOutlet: canonicalKodeOutlet,
      namaOutlet,
      kodeBarang,
      namaBarang,
      qty: String(qty),
      status: 'DRAFT',
      ekspedisi,
      leadTimeHari: leadTimeHari ?? null,
      pic,
      catatan,
    }).returning({
      id: outboundLog.id,
      noDo: outboundLog.noDo,
      tanggalOrder: outboundLog.tanggalOrder,
      kodeOutlet: outboundLog.kodeOutlet,
      namaOutlet: outboundLog.namaOutlet,
      kodeBarang: outboundLog.kodeBarang,
      namaBarang: outboundLog.namaBarang,
      qty: outboundLog.qty,
      status: outboundLog.status,
      leadTimeHari: outboundLog.leadTimeHari,
      pic: outboundLog.pic,
    });

    const row = inserted[0];
    const warnings: Array<{ code: string; kodeOutlet: string; message: string }> = [];
    if (!outletFound && !autoRegistered) {
      warnings.push({
        code: 'OUTLET_NOT_IN_MASTER',
        kodeOutlet,
        message: `Outlet "${kodeOutlet}" tidak ditemukan di master_outlet. DO tetap disimpan, namun nama/lead time master tidak tersedia; daftarkan outlet di Master Outlet lalu atur lead time-nya.`,
      });
    } else if (leadTimeHari === null) {
      warnings.push({
        code: 'LEAD_TIME_NOT_CONFIGURED',
        kodeOutlet,
        message: `Outlet "${canonicalKodeOutlet}" belum memiliki lead time di lead_time_outlet. Atur di menu Atur Lead Time Outlet.`,
      });
    }
    return NextResponse.json({
      ok: true,
      entity,
      row: row ? { ...row, qty: toNum(row.qty) } : null,
      warnings,
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal menyimpan outbound DO.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (isViewer(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat mengubah data DO.', 403);

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const action = String(body.action ?? '').trim().toLowerCase();

    // --- dismiss_sync_warnings: tandai peringatan sinkronisasi sudah direview (SPV/HOD) ---
    if (action === 'dismiss_sync_warnings') {
      if (!isManagerRole(session.role)) {
        return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat menandai peringatan sinkronisasi.', 403);
      }
      const dismissed = await dismissOutboundSyncWarnings(entity);
      return NextResponse.json({ ok: true, entity, action: 'dismiss_sync_warnings', dismissed });
    }

    // --- sync_outlets_to_master: backfill & kanonikalisasi outlet outbound_log ke master_outlet ---
    if (action === 'sync_outlets_to_master') {
      if (!isManagerRole(session.role)) {
        return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat menyinkronkan outlet ke master.', 403);
      }

      const pairs = await db
        .select({ kodeOutlet: outboundLog.kodeOutlet, namaOutlet: outboundLog.namaOutlet })
        .from(outboundLog)
        .groupBy(outboundLog.kodeOutlet, outboundLog.namaOutlet);

      const initialResolved = await resolveOutletsAndLeadTimes(
        dbMaster,
        pairs.flatMap((p) => [p.kodeOutlet, p.namaOutlet]).filter((v): v is string => typeof v === 'string' && v.trim() !== '')
      );

      const canonicalCache = new Map<string, AutoRegisterOutletResult>();
      let newlyRegistered = 0;
      let alreadyInMaster = 0;
      let updatedOutboundRows = 0;
      const MAX_DETAILS = 100;
      const details: Array<{
        rawOutlet: string;
        kodeOutlet: string;
        namaOutlet: string;
        kategori: string;
        leadTimeHari: number | null;
        isNewlyRegistered: boolean;
        updatedRows: number;
      }> = [];

      for (const pair of pairs) {
        const kodeRaw = String(pair.kodeOutlet ?? '').trim();
        const namaRaw = String(pair.namaOutlet ?? '').trim();
        const rawOutlet = chooseSyncOutletRaw(kodeRaw, namaRaw);
        if (!rawOutlet) continue;

        const existing = findMasterResolved(initialResolved, kodeRaw, namaRaw);
        let canonical: AutoRegisterOutletResult;
        let registeredThisPair = false;
        if (existing) {
          canonical = {
            kodeOutlet: existing.kodeOutlet,
            namaOutlet: existing.namaOutlet,
            kategori: classifyOutletCategory(existing.namaOutlet),
            leadTimeHari: existing.leadTimeHari,
            isNewlyRegistered: false,
          };
        } else {
          const cacheKey = normalizeOutletKey(rawOutlet);
          const cached = canonicalCache.get(cacheKey);
          if (cached) {
            canonical = cached;
          } else {
            canonical = await autoRegisterOutletAndLeadTime(dbMaster, { entity, rawOutlet });
            canonicalCache.set(cacheKey, canonical);
            registeredThisPair = canonical.isNewlyRegistered;
            if (registeredThisPair) {
              // Daftarkan juga ke map lokal agar pasangan berikutnya dengan kode/nama
              // kanonik yang sama langsung menemukan master tanpa query tambahan.
              const resolvedCanonical: ResolvedOutletLeadTime = {
                kodeOutlet: canonical.kodeOutlet,
                namaOutlet: canonical.namaOutlet,
                leadTimeHari: canonical.leadTimeHari,
                foundInMaster: true,
              };
              const codeKey = normalizeOutletKey(canonical.kodeOutlet);
              const nameKey = normalizeOutletKey(canonical.namaOutlet);
              if (codeKey) initialResolved.set(codeKey, resolvedCanonical);
              if (nameKey && !initialResolved.get(nameKey)?.foundInMaster) {
                initialResolved.set(nameKey, resolvedCanonical);
              }
            }
          }
        }
        if (registeredThisPair) newlyRegistered += 1;
        else alreadyInMaster += 1;

        const needsUpdate =
          pair.kodeOutlet !== canonical.kodeOutlet ||
          (pair.namaOutlet ?? null) !== canonical.namaOutlet;
        let updatedRows = 0;
        if (needsUpdate) {
          const pairWhere = and(
            eq(outboundLog.kodeOutlet, pair.kodeOutlet),
            pair.namaOutlet === null
              ? isNull(outboundLog.namaOutlet)
              : eq(outboundLog.namaOutlet, pair.namaOutlet)
          );
          const updated = await db
            .update(outboundLog)
            .set({ kodeOutlet: canonical.kodeOutlet, namaOutlet: canonical.namaOutlet })
            .where(pairWhere)
            .returning({ id: outboundLog.id });
          updatedRows = updated.length;
          updatedOutboundRows += updatedRows;
        }

        if ((registeredThisPair || updatedRows > 0) && details.length < MAX_DETAILS) {
          details.push({
            rawOutlet,
            kodeOutlet: canonical.kodeOutlet,
            namaOutlet: canonical.namaOutlet,
            kategori: canonical.kategori,
            leadTimeHari: canonical.leadTimeHari,
            isNewlyRegistered: registeredThisPair,
            updatedRows,
          });
        }
      }

      return NextResponse.json({
        ok: true,
        entity,
        action: 'sync_outlets_to_master',
        scannedOutlets: pairs.length,
        newlyRegistered,
        alreadyInMaster,
        updatedOutboundRows,
        details,
      });
    }

    // --- batch_status: update banyak baris sekaligus ---
    if (action === 'batch_status') {
      const idsRaw = Array.isArray(body.ids) ? body.ids : [];
      const ids = Array.from(new Set(idsRaw.map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0)));
      const nextStatus = normalizeStatus(body.status);
      const allowedBatch: OutboundStatus[] = ['PICKED', 'DISPATCHED', 'DELIVERED'];
      if (ids.length === 0) return jsonError('ids wajib diisi (minimal 1).');
      if (!nextStatus || !allowedBatch.includes(nextStatus)) {
        return jsonError('Status batch tidak valid. Gunakan PICKED, DISPATCHED, atau DELIVERED.');
      }

      const rows = await db.select().from(outboundLog).where(inArray(outboundLog.id, ids));
      if (rows.length === 0) return jsonError('DO tidak ditemukan.', 404);

      // Validasi transisi per baris; kumpulkan yang boleh diupdate.
      const eligible = rows.filter((r) => canTransitionOutboundStatus((normalizeStatus(r.status) || 'DRAFT') as OutboundStatus, nextStatus));
      if (eligible.length === 0) {
        return jsonError(`Tidak ada baris yang dapat dipindahkan ke ${nextStatus} (transisi tidak diizinkan).`, 409);
      }

      // Cek stok untuk DRAFT -> PICKED.
      if (nextStatus === 'PICKED') {
        const qtyBySku = new Map<string, number>();
        for (const row of eligible) {
          const from = (normalizeStatus(row.status) || 'DRAFT') as OutboundStatus;
          if (from === 'DRAFT') {
            qtyBySku.set(row.kodeBarang, (qtyBySku.get(row.kodeBarang) || 0) + toNum(row.qty));
          }
        }
        for (const [kodeBarang, qtyNeeded] of qtyBySku.entries()) {
          const saldo = await getCurrentSaldo(db, kodeBarang);
          if (qtyNeeded > saldo) {
            return jsonError(`Stok tidak cukup untuk ${kodeBarang} saat PICKED. Saldo: ${saldo}, diminta: ${qtyNeeded}.`, 409);
          }
        }
      }

      const today = getTodayWitaIso();
      const tanggalInput = normalizeDateToWitaIso(body.tanggal) || today;
      let deliveryLeadMap: Map<string, ResolvedOutletLeadTime> | null = null;
      if (nextStatus === 'DELIVERED') {
        deliveryLeadMap = await resolveOutletsAndLeadTimes(
          dbMaster,
          eligible.flatMap((r) => [r.kodeOutlet, r.namaOutlet])
        );
      }
      const updatedRows: any[] = [];
      for (const row of eligible) {
        const rowUpdates: Record<string, unknown> = { status: nextStatus };
        if (nextStatus === 'PICKED') rowUpdates.tanggalPick = tanggalInput;
        if (nextStatus === 'DISPATCHED') rowUpdates.tanggalDispatch = tanggalInput;
        if (nextStatus === 'DELIVERED') {
          const resolved = deliveryLeadMap ? findResolvedOutlet(deliveryLeadMap, row.kodeOutlet, row.namaOutlet) : null;
          const effectiveLead = resolved?.leadTimeHari ?? row.leadTimeHari ?? null;
          rowUpdates.tglAktualTiba = tanggalInput;
          rowUpdates.leadTimeHari = effectiveLead;
          rowUpdates.selisihHari = computeSelisihHari({ tanggalOrder: row.tanggalOrder, tglAktualTiba: tanggalInput, leadTimeHari: effectiveLead });
        }
        const updated = await db
          .update(outboundLog)
          .set(rowUpdates)
          .where(eq(outboundLog.id, row.id))
          .returning({ id: outboundLog.id, noDo: outboundLog.noDo, status: outboundLog.status, selisihHari: outboundLog.selisihHari, tanggalPick: outboundLog.tanggalPick, tanggalDispatch: outboundLog.tanggalDispatch, tglAktualTiba: outboundLog.tglAktualTiba });
        if (updated[0]) updatedRows.push(updated[0]);
      }

      return NextResponse.json({
        ok: true,
        entity,
        action: 'batch_status',
        to: nextStatus,
        requested: ids.length,
        matched: rows.length,
        updatedCount: updatedRows.length,
        skipped: rows.length - updatedRows.length,
        rows: updatedRows,
      });
    }

    // --- update_dates: edit tanggal per baris ---
    if (action === 'update_dates') {
      const id = body.id !== undefined && body.id !== null ? Number(body.id) : NaN;
      if (!Number.isFinite(id) || id <= 0) return jsonError('id wajib diisi untuk update_dates.');

      const rows = await db.select().from(outboundLog).where(eq(outboundLog.id, id)).limit(1);
      if (rows.length === 0) return jsonError('DO tidak ditemukan.', 404);
      const row = rows[0];

      const updates: Record<string, unknown> = {};
      let effectiveLead: number | null = row.leadTimeHari ?? null;
      if (effectiveLead === null) {
        const resolvedMap = await resolveOutletsAndLeadTimes(dbMaster, [row.kodeOutlet, row.namaOutlet]);
        const resolved = findResolvedOutlet(resolvedMap, row.kodeOutlet, row.namaOutlet);
        if (resolved?.leadTimeHari !== null && resolved?.leadTimeHari !== undefined) {
          effectiveLead = resolved.leadTimeHari;
          updates.leadTimeHari = resolved.leadTimeHari;
        }
      }
      if (body.tanggalPick !== undefined) {
        const v = String(body.tanggalPick ?? '').trim();
        updates.tanggalPick = v ? (normalizeDateToWitaIso(v) || null) : null;
        if (v && !updates.tanggalPick) return jsonError('tanggalPick tidak valid.');
      }
      if (body.tanggalDispatch !== undefined) {
        const v = String(body.tanggalDispatch ?? '').trim();
        updates.tanggalDispatch = v ? (normalizeDateToWitaIso(v) || null) : null;
        if (v && !updates.tanggalDispatch) return jsonError('tanggalDispatch tidak valid.');
      }
      if (body.tglAktualTiba !== undefined) {
        const v = String(body.tglAktualTiba ?? '').trim();
        const parsed = v ? normalizeDateToWitaIso(v) : null;
        if (v && !parsed) return jsonError('tglAktualTiba tidak valid.');
        updates.tglAktualTiba = parsed;
        if (parsed) {
          updates.selisihHari = computeSelisihHari({ tanggalOrder: row.tanggalOrder, tglAktualTiba: parsed, leadTimeHari: effectiveLead });
        } else {
          updates.selisihHari = null;
        }
      }
      if (Object.keys(updates).length === 0) return jsonError('Tidak ada tanggal yang diperbarui.');

      const updated = await db
        .update(outboundLog)
        .set(updates)
        .where(eq(outboundLog.id, id))
        .returning({ id: outboundLog.id, noDo: outboundLog.noDo, status: outboundLog.status, tanggalPick: outboundLog.tanggalPick, tanggalDispatch: outboundLog.tanggalDispatch, tglAktualTiba: outboundLog.tglAktualTiba, leadTimeHari: outboundLog.leadTimeHari, selisihHari: outboundLog.selisihHari });

      return NextResponse.json({ ok: true, entity, action: 'update_dates', row: updated[0] ?? null });
    }

    // --- batch_dispatch_deliver: aksi khusus SPV/HOD (PICKED/DISPATCHED -> DISPATCHED+DELIVERED sekaligus) ---
    if (action === 'batch_dispatch_deliver') {
      const roleUpper = String(session.role || '').trim().toUpperCase();
      const allowedRoles = ['SPV', 'SUPERVISOR', 'HOD'];
      if (!allowedRoles.includes(roleUpper)) {
        return jsonError('Akses ditolak. Hanya Supervisor (SPV) dan HOD yang dapat memproses Dispatch & Delivery massal.', 403);
      }

      const mode = String(body.mode ?? '').trim().toUpperCase();
      const isTargetTibaMode = mode === 'TARGET_TIBA';
      const MAX_BATCH_ROWS = 200;

      const idsRaw = Array.isArray(body.ids) ? body.ids : [];
      const ids = Array.from(new Set(idsRaw.map((v) => Number(v)).filter((n) => Number.isFinite(n) && n > 0)));
      const allMatching = body.allMatching === true;

      let rows: any[] = [];
      if (ids.length > 0) {
        if (ids.length > MAX_BATCH_ROWS) {
          return jsonError(`Maksimal ${MAX_BATCH_ROWS} baris per permintaan. Diterima ${ids.length} baris.`, 400, 'TOO_MANY_ROWS');
        }
        rows = await db.select().from(outboundLog).where(inArray(outboundLog.id, ids));
      } else if (allMatching) {
        // Resolve rows by the same filter semantics used by GET (status/from/to/q/otd/allDates/month)
        const statusFilter = normalizeStatus(body.statusFilter ?? body.filterStatus);
        const fromRaw = String(body.from ?? '').trim();
        const toRaw = String(body.to ?? '').trim();
        const q = String(body.q ?? '').trim();
        if (fromRaw && !isIsoDateString(fromRaw)) return jsonError('Parameter from tidak valid. Gunakan YYYY-MM-DD.');
        if (toRaw && !isIsoDateString(toRaw)) return jsonError('Parameter to tidak valid. Gunakan YYYY-MM-DD.');
        if (fromRaw && toRaw && fromRaw > toRaw) return jsonError('Parameter tanggal tidak valid (from harus <= to).');
        const otdParsed = parseOtdFilter(body.otd);
        if (!otdParsed.ok) {
          return jsonError('Parameter otd tidak valid. Gunakan ALL, ON_TIME, atau DELAY.');
        }
        const otdFilter = otdParsed.value;

        const allDates = body.allDates === true || String(body.allDates ?? '').toLowerCase() === 'true';
        const month = normalizeMonthFilter(body.month !== undefined && body.month !== null ? String(body.month) : '');
        const monthBounds = month && !(allDates && !fromRaw && !toRaw) ? monthRange(month) : null;
        const start = fromRaw || monthBounds?.start || null;
        const end = toRaw || monthBounds?.end || null;

        const conds = [] as any[];
        if (start) conds.push(gte(outboundLog.tanggalOrder, start));
        if (end) conds.push(lte(outboundLog.tanggalOrder, end));
        if (statusFilter) conds.push(eq(outboundLog.status, statusFilter));
        if (otdFilter) conds.push(buildOtdCondition(otdFilter));
        if (q) {
          const like = `%${q}%`;
          conds.push(or(ilike(outboundLog.noDo, like), ilike(outboundLog.namaOutlet, like), ilike(outboundLog.kodeOutlet, like), ilike(outboundLog.kodeBarang, like), ilike(outboundLog.namaBarang, like)));
        }
        const whereClause = conds.length > 0 ? and(...conds) : undefined;
        rows = await db.select().from(outboundLog).where(whereClause).limit(MAX_BATCH_ROWS + 1);
        if (rows.length > MAX_BATCH_ROWS) {
          return jsonError(`Filter cocok dengan lebih dari ${MAX_BATCH_ROWS} baris. Persempit filter atau pilih maksimal ${MAX_BATCH_ROWS} baris.`, 400, 'TOO_MANY_ROWS');
        }
      } else {
        return jsonError('ids wajib diisi (minimal 1) atau gunakan allMatching=true.');
      }

      if (rows.length === 0) return jsonError('DO tidak ditemukan.', 404);
      if (rows.length > MAX_BATCH_ROWS) {
        return jsonError(`Maksimal ${MAX_BATCH_ROWS} baris per permintaan. Diterima ${rows.length} baris.`, 400, 'TOO_MANY_ROWS');
      }

      const today = getTodayWitaIso();
      const tanggalDispatchInput = body.tanggalDispatch !== undefined && String(body.tanggalDispatch ?? '').trim() !== ''
        ? (normalizeDateToWitaIso(body.tanggalDispatch) || null)
        : null;
      if (body.tanggalDispatch !== undefined && String(body.tanggalDispatch ?? '').trim() !== '' && !tanggalDispatchInput) {
        return jsonError('tanggalDispatch tidak valid.');
      }
      const tanggalTibaInputRaw = body.tglAktualTiba !== undefined ? String(body.tglAktualTiba ?? '').trim() : '';
      const tanggalTibaInput = tanggalTibaInputRaw ? (normalizeDateToWitaIso(tanggalTibaInputRaw) || null) : null;
      if (tanggalTibaInputRaw && !tanggalTibaInput) {
        return jsonError('tglAktualTiba tidak valid.');
      }
      const ekspedisiInput = body.ekspedisi !== undefined ? (String(body.ekspedisi ?? '').trim() || null) : undefined;
      const noResiInput = body.noResi !== undefined ? (String(body.noResi ?? '').trim() || null) : undefined;
      const catatanInput = body.catatan !== undefined ? (String(body.catatan ?? '').trim() || null) : undefined;

      // Resolve master lead time per outlet (source of truth) via resolver ternormalisasi.
      const resolvedLeadMap = await resolveOutletsAndLeadTimes(
        dbMaster,
        rows.flatMap((r) => [r.kodeOutlet, r.namaOutlet])
      );

      // Eligible: PICKED or DISPATCHED only (per spec). Others are skipped.
      const eligibleRows = rows.filter((r) => {
        const st = (normalizeStatus(r.status) || 'DRAFT') as OutboundStatus;
        return st === 'PICKED' || st === 'DISPATCHED';
      });
      if (!isTargetTibaMode && eligibleRows.length === 0) {
        return jsonError('Tidak ada baris PICKED/DISPATCHED yang dapat diproses menjadi DISPATCH & DELIVERED.', 409);
      }

      const skippedDetails: Array<{ id: number; noDo: string; status: string; reason: string }> = [];
      const updatedRows: any[] = [];
      for (const row of rows) {
        const fromStatus = (normalizeStatus(row.status) || 'DRAFT') as OutboundStatus;
        if (fromStatus !== 'PICKED' && fromStatus !== 'DISPATCHED') {
          skippedDetails.push({ id: row.id, noDo: row.noDo, status: String(row.status ?? ''), reason: 'STATUS_NOT_ELIGIBLE' });
          continue;
        }

        const resolvedOutlet = findResolvedOutlet(resolvedLeadMap, row.kodeOutlet, row.namaOutlet);
        const resolvedMasterLead = resolvedOutlet?.leadTimeHari ?? null;

        let masterLead: number | null;
        if (isTargetTibaMode) {
          if (resolvedMasterLead === null || !Number.isFinite(resolvedMasterLead)) {
            skippedDetails.push({ id: row.id, noDo: row.noDo, status: String(row.status ?? ''), reason: 'LEAD_TIME_MISSING' });
            continue;
          }
          masterLead = resolvedMasterLead;
        } else {
          masterLead = resolvedMasterLead ?? (typeof row.leadTimeHari === 'number' && Number.isFinite(row.leadTimeHari) ? row.leadTimeHari : null);
        }

        // Jangan menimpa tanggalDispatch yang sudah ada.
        const tanggalDispatch = row.tanggalDispatch || tanggalDispatchInput || today;

        let tglAktualTiba: string;
        if (isTargetTibaMode) {
          if (masterLead === null) {
            skippedDetails.push({ id: row.id, noDo: row.noDo, status: String(row.status ?? ''), reason: 'LEAD_TIME_MISSING' });
            continue;
          }
          // Rumus konsisten: Target Tiba = Tanggal Order + Lead Time (master).
          const targetTiba = addDaysToIsoDate(row.tanggalOrder, masterLead);
          if (!targetTiba) {
            skippedDetails.push({ id: row.id, noDo: row.noDo, status: String(row.status ?? ''), reason: 'INVALID_TANGGAL_ORDER' });
            continue;
          }
          tglAktualTiba = targetTiba;
        } else {
          const targetTiba = (masterLead !== null && masterLead !== undefined)
            ? addDaysToIsoDate(row.tanggalOrder, masterLead)
            : null;
          tglAktualTiba = tanggalTibaInput || targetTiba || tanggalDispatch || today;
        }

        const rowUpdates: Record<string, unknown> = {
          status: 'DELIVERED',
          tanggalDispatch,
          tglAktualTiba,
          leadTimeHari: masterLead,
          selisihHari: computeSelisihHari({
            tanggalOrder: row.tanggalOrder,
            tglAktualTiba,
            leadTimeHari: masterLead,
          }),
        };
        if (ekspedisiInput !== undefined) rowUpdates.ekspedisi = ekspedisiInput;
        if (noResiInput !== undefined) rowUpdates.noResi = noResiInput;
        if (catatanInput !== undefined) rowUpdates.catatan = catatanInput;
        // Jika masih PICKED, pastikan tanggalPick tetap ada (tidak diubah).

        const updated = await db
          .update(outboundLog)
          .set(rowUpdates)
          .where(eq(outboundLog.id, row.id))
          .returning({
            id: outboundLog.id,
            noDo: outboundLog.noDo,
            status: outboundLog.status,
            tanggalDispatch: outboundLog.tanggalDispatch,
            tglAktualTiba: outboundLog.tglAktualTiba,
            leadTimeHari: outboundLog.leadTimeHari,
            selisihHari: outboundLog.selisihHari,
          });
        if (updated[0]) updatedRows.push(updated[0]);
        else skippedDetails.push({ id: row.id, noDo: row.noDo, status: String(row.status ?? ''), reason: 'UPDATE_FAILED' });
      }

      return NextResponse.json({
        ok: true,
        entity,
        action: 'batch_dispatch_deliver',
        mode: isTargetTibaMode ? 'TARGET_TIBA' : (mode || 'DEFAULT'),
        to: 'DELIVERED',
        requested: ids.length > 0 ? ids.length : rows.length,
        matched: rows.length,
        eligible: eligibleRows.length,
        updatedCount: updatedRows.length,
        skipped: rows.length - updatedRows.length,
        skippedDetails,
        rows: updatedRows,
      });
    }

    // --- default: transisi status (perilaku lama) ---
    const noDo = String(body.noDo ?? '').trim();
    const id = body.id !== undefined && body.id !== null ? Number(body.id) : null;
    const nextStatus = normalizeStatus(body.status);
    if (!nextStatus) return jsonError('Status tujuan tidak valid.');
    if (!noDo && !id) return jsonError('noDo atau id wajib diisi.');

    const rows = await db
      .select()
      .from(outboundLog)
      .where(noDo ? eq(outboundLog.noDo, noDo) : eq(outboundLog.id, id as number));

    if (rows.length === 0) return jsonError('DO tidak ditemukan.', 404);

    const currentStatus = normalizeStatus(rows[0].status) || 'DRAFT';
    if (!canTransitionOutboundStatus(currentStatus, nextStatus)) {
      return jsonError(`Transisi status tidak diizinkan: ${currentStatus} -> ${nextStatus}.`, 409);
    }

    // Saat DO mulai dipick (keluar gudang), pastikan stok cukup. DRAFT tidak memotong stok.
    if (nextStatus === 'PICKED' && currentStatus === 'DRAFT') {
      const qtyBySku = new Map<string, number>();
      for (const row of rows) {
        qtyBySku.set(row.kodeBarang, (qtyBySku.get(row.kodeBarang) || 0) + toNum(row.qty));
      }
      for (const [kodeBarang, qtyNeeded] of qtyBySku.entries()) {
        const saldo = await getCurrentSaldo(db, kodeBarang);
        if (qtyNeeded > saldo) {
          return jsonError(`Stok tidak cukup untuk ${kodeBarang} saat PICKED. Saldo: ${saldo}, diminta: ${qtyNeeded}.`, 409);
        }
      }
    }

    const today = getTodayWitaIso();
    const updates: Record<string, unknown> = { status: nextStatus };

    if (nextStatus === 'PICKED') {
      updates.tanggalPick = normalizeDateToWitaIso(body.tanggalPick) || today;
    }
    if (nextStatus === 'DISPATCHED') {
      updates.tanggalDispatch = normalizeDateToWitaIso(body.tanggalDispatch) || today;
      if (body.noResi !== undefined) updates.noResi = String(body.noResi ?? '').trim() || null;
      if (body.ekspedisi !== undefined) updates.ekspedisi = String(body.ekspedisi ?? '').trim() || null;
      if (body.buktiResiUrl !== undefined) {
        const validated = validateBuktiResiUrl(body.buktiResiUrl);
        if (!validated.ok) return jsonError(validated.error);
        updates.buktiResiUrl = validated.value;
      }
    }
    if (nextStatus === 'DELIVERED') {
      const tglAktualTiba = normalizeDateToWitaIso(body.tglAktualTiba) || today;
      updates.tglAktualTiba = tglAktualTiba;
    }
    if (nextStatus === 'CANCELLED') {
      updates.catatan = String(body.catatan ?? rows[0].catatan ?? '').trim() || rows[0].catatan;
    }
    if (body.catatan !== undefined && nextStatus !== 'CANCELLED') {
      updates.catatan = String(body.catatan ?? '').trim() || null;
    }

    let deliveryLeadMap: Map<string, ResolvedOutletLeadTime> | null = null;
    if (nextStatus === 'DELIVERED') {
      deliveryLeadMap = await resolveOutletsAndLeadTimes(
        dbMaster,
        rows.flatMap((r) => [r.kodeOutlet, r.namaOutlet])
      );
    }
    const updatedRows: any[] = [];
    for (const row of rows) {
      const rowUpdates = { ...updates };
      if (nextStatus === 'DELIVERED') {
        const resolved = deliveryLeadMap ? findResolvedOutlet(deliveryLeadMap, row.kodeOutlet, row.namaOutlet) : null;
        const effectiveLead = resolved?.leadTimeHari ?? row.leadTimeHari ?? null;
        const tglAktualTiba = String(rowUpdates.tglAktualTiba || getTodayWitaIso());
        rowUpdates.leadTimeHari = effectiveLead;
        rowUpdates.selisihHari = computeSelisihHari({ tanggalOrder: row.tanggalOrder, tglAktualTiba, leadTimeHari: effectiveLead });
      }
      const updated = await db
        .update(outboundLog)
        .set(rowUpdates)
        .where(eq(outboundLog.id, row.id))
        .returning({
          id: outboundLog.id,
          noDo: outboundLog.noDo,
          status: outboundLog.status,
          tanggalPick: outboundLog.tanggalPick,
          tanggalDispatch: outboundLog.tanggalDispatch,
          tglAktualTiba: outboundLog.tglAktualTiba,
          selisihHari: outboundLog.selisihHari,
          noResi: outboundLog.noResi,
          buktiResiUrl: outboundLog.buktiResiUrl,
        });
      if (updated[0]) updatedRows.push(updated[0]);
    }

    return NextResponse.json({
      ok: true,
      entity,
      noDo: noDo || rows[0].noDo,
      from: currentStatus,
      to: nextStatus,
      updatedCount: updatedRows.length,
      rows: updatedRows,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal memperbarui status DO.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
