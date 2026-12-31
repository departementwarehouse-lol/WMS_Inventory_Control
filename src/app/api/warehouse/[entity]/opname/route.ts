import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { masterBarang, stockOpname } from '@/db/schema/warehouse';
import { computeStokSistemAt } from '@/lib/stock-balance';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso } from '@/lib/warehouse';
import { canCountOpname, canViewOpnameResults } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function isRowCounted(status: unknown): boolean {
  return String(status ?? '').trim().toUpperCase() !== 'OPEN';
}

type CutoffTimestampRow = {
  tanggalDiscrep?: Date | string | null;
  updatedAt?: Date | string | null;
  createdAt?: Date | string | null;
};

/** Timestamp presisi untuk cut-off mutasi: tanggalDiscrep -> updatedAt -> createdAt -> now. */
function resolveCutoffAt(row?: CutoffTimestampRow | null, fallbackNow?: Date): Date {
  const candidates = [row?.tanggalDiscrep, row?.updatedAt, row?.createdAt];
  for (const value of candidates) {
    if (!value) continue;
    const parsed = value instanceof Date ? value : new Date(value);
    if (Number.isFinite(parsed.getTime())) return parsed;
  }
  return fallbackNow ?? new Date();
}

const OPNAME_STATUSES = ['OPEN', 'PENDING', 'APPROVED', 'CANCELLED', 'DISCREPANCY', 'REJECTED'] as const;
const MAX_BULK_APPROVE_ROWS = 200;
const BULK_APPROVE_NO_DISCREPANCY_REASON = '[Lainnya] Approve massal tanpa selisih (stok sistem = stok fisik)';

function discrepancyCondition() {
  return sql`(upper(trim(${stockOpname.statusRekonsiliasi})) = 'DISCREPANCY' or (upper(trim(${stockOpname.statusRekonsiliasi})) not in ('OPEN', 'CANCELLED', 'REJECTED') and coalesce(${stockOpname.selisih}, 0) <> 0))`;
}

type OpnameFilterInput = {
  periode: string;
  allDates: boolean;
  q: string;
  statusFilter: string | null;
  isDiscrepFilter?: boolean;
  countedFilter?: 'yes' | 'no' | null;
};

/** Pembentuk kondisi filter bersama untuk GET dan aksi bulk. */
function buildOpnameFilters(input: OpnameFilterInput) {
  const dateConditions = [] as any[];
  if (!input.allDates && /^\d{4}-\d{2}$/.test(input.periode)) {
    dateConditions.push(eq(stockOpname.periode, input.periode));
  }
  const dateWhere = dateConditions.length > 0 ? and(...dateConditions) : undefined;

  const conditions = [...dateConditions];
  if (input.isDiscrepFilter || input.statusFilter === 'DISCREPANCY') conditions.push(discrepancyCondition());
  else if (input.statusFilter) conditions.push(eq(stockOpname.statusRekonsiliasi, input.statusFilter));
  if (input.countedFilter === 'yes') conditions.push(sql`upper(trim(${stockOpname.statusRekonsiliasi})) <> 'OPEN'`);
  if (input.countedFilter === 'no') conditions.push(sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'OPEN'`);
  if (input.q) {
    const like = `%${input.q}%`;
    conditions.push(or(ilike(stockOpname.kodeBarang, like), ilike(stockOpname.namaBarang, like), ilike(stockOpname.pic, like), ilike(stockOpname.picDiscrep, like)));
  }
  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  return { dateConditions, dateWhere, conditions, whereClause };
}

type OpnameResponseRow = {
  id: number;
  periode: string;
  tanggalSo: string;
  kodeBarang: string;
  namaBarang: string | null;
  stokSistem: unknown;
  stokFisik: unknown;
  selisih: unknown;
  statusRekonsiliasi: string;
  alasanSelisih?: string | null;
  pic?: string | null;
  picDiscrep?: string | null;
  tanggalDiscrep?: Date | string | null;
  picApprove?: string | null;
  tanggalApprove?: Date | string | null;
};

function serializeOpnameRow<T extends OpnameResponseRow>(row: T, canViewResults: boolean) {
  const status = String(row.statusRekonsiliasi ?? '').trim().toUpperCase();
  const isCounted = isRowCounted(row.statusRekonsiliasi);
  const selisihNum = row.selisih === null || row.selisih === undefined ? null : toNum(row.selisih);
  const hasDiscrepancy = status === 'DISCREPANCY' || (isCounted && selisihNum !== null && selisihNum !== 0);
  return {
    ...row,
    isCounted,
    hasDiscrepancy,
    stokSistem: canViewResults ? toNum(row.stokSistem) : null,
    // Blind count: hasil fisik perintah SO yang belum dihitung tidak boleh bocor ke non-supervisor.
    stokFisik: isCounted || canViewResults ? toNum(row.stokFisik) : null,
    selisih: canViewResults ? selisihNum : null,
    // Alasan selisih hanya untuk supervisor; non-supervisor boleh kirim saat recount discrep tapi tidak menerima angka sistem/selisih.
    alasanSelisih: canViewResults ? (row.alasanSelisih ?? null) : null,
    pic: row.pic ?? null,
    picDiscrep: row.picDiscrep ?? null,
    tanggalDiscrep: row.tanggalDiscrep ?? null,
    picApprove: row.picApprove ?? null,
    tanggalApprove: row.tanggalApprove ?? null,
  };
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
    const periode = (url.searchParams.get('periode') || '').trim(); // YYYY-MM
    const allDates = String(url.searchParams.get('allDates') || '').toLowerCase() === 'true';
    const q = (url.searchParams.get('q') || '').trim();
    const rawStatus = (url.searchParams.get('status') || '').trim().toUpperCase();
    let statusFilter: string | null = null;
    if (rawStatus && rawStatus !== 'ALL') {
      if (!(OPNAME_STATUSES as readonly string[]).includes(rawStatus)) {
        return jsonError('Parameter status tidak valid. Gunakan ALL, OPEN, PENDING, APPROVED, CANCELLED, DISCREPANCY, atau REJECTED.');
      }
      statusFilter = rawStatus;
    }
    const filterParam = (url.searchParams.get('filter') || '').trim().toLowerCase();
    const isDiscrepFilter = filterParam === 'discrep' || filterParam === 'discrepancy';
    const countedRaw = (url.searchParams.get('counted') || '').trim().toLowerCase();
    let countedFilter: 'yes' | 'no' | null = null;
    if (countedRaw && countedRaw !== 'all') {
      if (countedRaw !== 'yes' && countedRaw !== 'no') {
        return jsonError('Parameter counted tidak valid. Gunakan all, yes, atau no.');
      }
      countedFilter = countedRaw;
    }
    const pageRaw = Math.trunc(Number(url.searchParams.get('page') || 1));
    const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
    const sizeRaw = Math.trunc(Number(url.searchParams.get('pageSize') || 10));
    const pageSize = Number.isFinite(sizeRaw) && sizeRaw > 0 ? Math.min(200, sizeRaw) : 10;

    // Filter periode dipakai untuk rows DAN agregat (kecuali allDates=true).
    const { dateWhere, whereClause } = buildOpnameFilters({
      periode,
      allDates,
      q,
      statusFilter,
      isDiscrepFilter,
      countedFilter,
    });

    const [rows, countRows, kpiRows, totalRows] = await Promise.all([
      db
        .select({
          id: stockOpname.id,
          periode: stockOpname.periode,
          tanggalSo: stockOpname.tanggalSo,
          kodeBarang: stockOpname.kodeBarang,
          namaBarang: stockOpname.namaBarang,
          stokSistem: stockOpname.stokSistem,
          stokFisik: stockOpname.stokFisik,
          selisih: stockOpname.selisih,
          statusRekonsiliasi: stockOpname.statusRekonsiliasi,
          alasanSelisih: stockOpname.alasanSelisih,
          pic: stockOpname.pic,
          picDiscrep: stockOpname.picDiscrep,
          tanggalDiscrep: stockOpname.tanggalDiscrep,
          picApprove: stockOpname.picApprove,
          tanggalApprove: stockOpname.tanggalApprove,
        })
        .from(stockOpname)
        .where(whereClause)
        .orderBy(desc(stockOpname.tanggalSo), desc(stockOpname.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      // Summary per status seluruh periode (tanpa filter status/q/pagination).
      db
        .select({
          totalAll: sql<number>`count(*)::int`,
          totalOpen: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'OPEN'))::int`,
          totalPending: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'PENDING'))::int`,
          totalDiscrepancy: sql<number>`(count(*) filter (where ${discrepancyCondition()}))::int`,
          totalApproved: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'))::int`,
          totalRejected: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'REJECTED'))::int`,
          totalCancelled: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'CANCELLED'))::int`,
        })
        .from(stockOpname)
        .where(dateWhere),
      db
        .select({
          totalSelisihApproved: sql<string>`coalesce(sum(${stockOpname.selisih}) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'), 0)`,
        })
        .from(stockOpname)
        .where(dateWhere),
      db.select({ total: sql<number>`count(*)::int` }).from(stockOpname).where(whereClause),
    ]);

    const cr = countRows[0];
    const totalAll = toNum(cr?.totalAll);
    const totalOpen = toNum(cr?.totalOpen);
    const totalPending = toNum(cr?.totalPending);
    const totalDiscrepancy = toNum(cr?.totalDiscrepancy);
    const totalApproved = toNum(cr?.totalApproved);
    const totalRejected = toNum(cr?.totalRejected);
    const totalCancelled = toNum(cr?.totalCancelled);
    const counts = {
      ALL: totalAll,
      OPEN: totalOpen,
      PENDING: totalPending,
      DISCREPANCY: totalDiscrepancy,
      APPROVED: totalApproved,
      REJECTED: totalRejected,
      CANCELLED: totalCancelled,
      totalAll,
      totalOpen,
      totalPending,
      totalDiscrepancy,
      totalApproved,
      totalRejected,
      totalCancelled,
    };
    const canViewResults = canViewOpnameResults(session.role);
    const kpi = {
      totalOpname: totalAll,
      openCount: totalOpen,
      pendingCount: totalPending,
      discrepCount: totalDiscrepancy,
      approvedCount: totalApproved,
      totalSelisihApproved: canViewResults ? toNum(kpiRows[0]?.totalSelisihApproved) : null,
    };
    const totalRowsCount = toNum(totalRows[0]?.total);
    const totalPages = Math.max(1, Math.ceil(totalRowsCount / pageSize));

    return NextResponse.json({
      ok: true,
      entity,
      filters: { periode: periode || null, allDates, status: statusFilter, counted: countedFilter ?? 'all', q },
      kpi,
      counts,
      pagination: { page, pageSize, totalRows: totalRowsCount, totalPages },
      rows: rows.map((r) => serializeOpnameRow(r, canViewResults)),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal memuat data stock opname.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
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

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const modeRaw = String(body.mode ?? '').trim().toLowerCase();
    const isBulkOrder = modeRaw === 'bulk_order' || Array.isArray(body.kodeBarangs);
    if (isBulkOrder) {
      if (!canViewOpnameResults(session.role)) {
        return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat membuat perintah SO massal.', 403);
      }
      if (!Array.isArray(body.kodeBarangs)) return jsonError('kodeBarangs harus berupa array string.');

      const seen = new Set<string>();
      const uniqueCodes: string[] = [];
      for (const raw of body.kodeBarangs) {
        if (typeof raw !== 'string' && typeof raw !== 'number') continue;
        const code = String(raw).trim();
        if (!code) continue;
        const key = code.toUpperCase();
        if (seen.has(key)) continue;
        seen.add(key);
        uniqueCodes.push(code);
      }
      if (uniqueCodes.length === 0) return jsonError('kodeBarangs wajib berisi minimal 1 SKU.');
      if (uniqueCodes.length > 500) return jsonError('Maksimal 500 SKU per request perintah SO massal.');

      const periode = String(body.periode ?? '').trim() || getTodayWitaIso().slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(periode)) return jsonError('periode harus format YYYY-MM.');
      const tanggalSo = normalizeDateToWitaIso(body.tanggalSo) || getTodayWitaIso();
      const catatan = String(body.catatan ?? body.alasanSelisih ?? '').trim() || null;
      const pic = session.namaLengkap || session.username;

      const [masterRows, existingRows] = await Promise.all([
        db
          .select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang })
          .from(masterBarang)
          .where(inArray(sql<string>`upper(trim(${masterBarang.kodeBarang}))`, uniqueCodes.map((c) => c.toUpperCase()))),
        db
          .select({ kodeBarang: stockOpname.kodeBarang })
          .from(stockOpname)
          .where(and(eq(stockOpname.periode, periode), eq(stockOpname.tanggalSo, tanggalSo))),
      ]);
      const masterByKey = new Map<string, { kodeBarang: string; namaBarang: string }>();
      for (const m of masterRows) {
        masterByKey.set(String(m.kodeBarang).trim().toUpperCase(), m);
      }
      const existingKeys = new Set(existingRows.map((r) => String(r.kodeBarang ?? '').trim().toUpperCase()));

      const cutoffAt = resolveCutoffAt(null);
      const sistemCache = new Map<string, number>();
      const getSistem = async (kode: string) => {
        const cached = sistemCache.get(kode);
        if (cached !== undefined) return cached;
        const value = await computeStokSistemAt(db, kode, tanggalSo, cutoffAt);
        sistemCache.set(kode, value);
        return value;
      };

      let skipped = 0;
      let notFound = 0;
      const toInsert: Array<typeof stockOpname.$inferInsert> = [];
      for (const code of uniqueCodes) {
        const key = code.toUpperCase();
        const master = masterByKey.get(key);
        if (!master) { notFound += 1; continue; }
        if (existingKeys.has(key)) { skipped += 1; continue; }
        existingKeys.add(key);
        const stokSistem = await getSistem(master.kodeBarang);
        toInsert.push({
          periode,
          tanggalSo,
          kodeBarang: master.kodeBarang,
          namaBarang: master.namaBarang,
          stokSistem: String(stokSistem),
          stokFisik: '0',
          selisih: '0',
          statusRekonsiliasi: 'OPEN',
          alasanSelisih: catatan,
          pic,
        });
      }

      if (toInsert.length > 0) await db.insert(stockOpname).values(toInsert);
      return NextResponse.json({
        ok: true,
        entity,
        created: toInsert.length,
        skipped,
        notFound,
        total: uniqueCodes.length,
      });
    }

    if (modeRaw && modeRaw !== 'order' && modeRaw !== 'count') {
      return jsonError('mode tidak valid. Gunakan order atau count.');
    }
    const rawStokFisik = body.stokFisik;
    const stokFisikBlank = rawStokFisik === undefined
      || rawStokFisik === null
      || (typeof rawStokFisik === 'string' && rawStokFisik.trim() === '');
    const isOrderMode = modeRaw === 'order' || (modeRaw !== 'count' && stokFisikBlank);

    if (isOrderMode) {
      if (!canViewOpnameResults(session.role)) {
        return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat membuat perintah SO.', 403);
      }
    } else if (!canCountOpname(session.role)) {
      return jsonError('Akses ditolak. Role Anda tidak dapat menghitung fisik stock opname.', 403);
    }

    const kodeBarang = String(body.kodeBarang ?? '').trim();
    const periode = String(body.periode ?? '').trim() || getTodayWitaIso().slice(0, 7);
    const tanggalSo = normalizeDateToWitaIso(body.tanggalSo) || getTodayWitaIso();
    const alasanSelisih = String(body.alasanSelisih ?? '').trim() || null;

    if (!kodeBarang) return jsonError('kodeBarang wajib diisi.');
    if (!/^\d{4}-\d{2}$/.test(periode)) return jsonError('periode harus format YYYY-MM.');

    let stokFisik = 0;
    if (!isOrderMode) {
      stokFisik = normalizeNumber(rawStokFisik, NaN);
      if (!Number.isFinite(stokFisik) || stokFisik < 0) return jsonError('stokFisik harus berupa angka >= 0.');
    }

    const skuRows = await db
      .select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang })
      .from(masterBarang)
      .where(eq(masterBarang.kodeBarang, kodeBarang))
      .limit(1);
    const sku = skuRows[0];
    if (!sku) return jsonError(`SKU ${kodeBarang} tidak ditemukan.`, 404);

    const pic = session.namaLengkap || session.username;
    const canViewResults = canViewOpnameResults(session.role);
    const returningShape = {
      id: stockOpname.id,
      periode: stockOpname.periode,
      tanggalSo: stockOpname.tanggalSo,
      kodeBarang: stockOpname.kodeBarang,
      namaBarang: stockOpname.namaBarang,
      stokSistem: stockOpname.stokSistem,
      stokFisik: stockOpname.stokFisik,
      selisih: stockOpname.selisih,
      statusRekonsiliasi: stockOpname.statusRekonsiliasi,
      alasanSelisih: stockOpname.alasanSelisih,
      pic: stockOpname.pic,
      picDiscrep: stockOpname.picDiscrep,
      tanggalDiscrep: stockOpname.tanggalDiscrep,
      picApprove: stockOpname.picApprove,
      tanggalApprove: stockOpname.tanggalApprove,
    };

    // Anti double-count untuk mode hitung fisik: cek kombinasi periode + tanggalSO + SKU.
    if (!isOrderMode) {
      const existingRows = await db
        .select()
        .from(stockOpname)
        .where(and(
          eq(stockOpname.periode, periode),
          eq(stockOpname.tanggalSo, tanggalSo),
          sql`upper(trim(${stockOpname.kodeBarang})) = ${kodeBarang.toUpperCase()}`,
        ))
        .orderBy(desc(stockOpname.id));

      const openRow = existingRows.find((r) => String(r.statusRekonsiliasi || '').trim().toUpperCase() === 'OPEN');
      if (openRow) {
        // Cut-off presisi jam/menit saat hitung fisik: transaksi sebelum cutoff ikut dihitung.
        const cutoffAt = new Date();
        const stokSistem = await computeStokSistemAt(db, openRow.kodeBarang, tanggalSo, cutoffAt);
        const updated = await db.update(stockOpname).set({
          stokSistem: String(stokSistem),
          stokFisik: String(stokFisik),
          selisih: String(stokFisik - stokSistem),
          statusRekonsiliasi: 'PENDING',
          alasanSelisih: body.alasanSelisih !== undefined ? alasanSelisih : openRow.alasanSelisih,
          pic,
        }).where(eq(stockOpname.id, openRow.id)).returning(returningShape);
        const updatedRow = updated[0];
        return NextResponse.json({
          ok: true,
          entity,
          row: updatedRow ? serializeOpnameRow(updatedRow, canViewResults) : null,
        });
      }

      const pendingRow = existingRows.find((r) => String(r.statusRekonsiliasi || '').trim().toUpperCase() === 'PENDING');
      if (pendingRow) {
        if (body.allowUpdate !== true) {
          return NextResponse.json({
            ok: false,
            code: 'ALREADY_COUNTED',
            error: 'SKU sudah dihitung, update penghitungan?',
            existingId: pendingRow.id,
            stokFisik: toNum(pendingRow.stokFisik),
          }, { status: 409 });
        }
        const pendingHasDiscrepancy = toNum(pendingRow.selisih) !== 0;
        const cutoffAt = new Date();
        const stokSistem = await computeStokSistemAt(db, pendingRow.kodeBarang, tanggalSo, cutoffAt);
        const updated = await db.update(stockOpname).set({
          stokSistem: String(stokSistem),
          stokFisik: String(stokFisik),
          selisih: String(stokFisik - stokSistem),
          statusRekonsiliasi: 'PENDING',
          alasanSelisih: body.alasanSelisih !== undefined ? alasanSelisih : pendingRow.alasanSelisih,
          // Recount pada baris PENDING yang masih berselisih: PIC awal dipertahankan, PIC discrep dicatat terpisah.
          pic: pendingHasDiscrepancy ? pendingRow.pic : pic,
          picDiscrep: pendingHasDiscrepancy ? pic : pendingRow.picDiscrep,
          tanggalDiscrep: pendingHasDiscrepancy ? cutoffAt : pendingRow.tanggalDiscrep,
        }).where(eq(stockOpname.id, pendingRow.id)).returning(returningShape);
        const updatedRow = updated[0];
        return NextResponse.json({
          ok: true,
          entity,
          row: updatedRow ? serializeOpnameRow(updatedRow, canViewResults) : null,
        });
      }

      const discrepRow = existingRows.find((r) => String(r.statusRekonsiliasi || '').trim().toUpperCase() === 'DISCREPANCY');
      if (discrepRow) {
        const cutoffAt = new Date();
        const stokSistem = await computeStokSistemAt(db, discrepRow.kodeBarang, tanggalSo, cutoffAt);
        const updated = await db.update(stockOpname).set({
          stokSistem: String(stokSistem),
          stokFisik: String(stokFisik),
          selisih: String(stokFisik - stokSistem),
          statusRekonsiliasi: 'PENDING',
          alasanSelisih: body.alasanSelisih !== undefined ? alasanSelisih : discrepRow.alasanSelisih,
          // PIC awal dipertahankan; user eksekusi discrep dicatat terpisah.
          pic: discrepRow.pic,
          picDiscrep: pic,
          tanggalDiscrep: cutoffAt,
        }).where(eq(stockOpname.id, discrepRow.id)).returning(returningShape);
        const updatedRow = updated[0];
        return NextResponse.json({
          ok: true,
          entity,
          row: updatedRow ? serializeOpnameRow(updatedRow, canViewResults) : null,
        });
      }

      if (existingRows.length > 0) {
        return NextResponse.json({
          ok: false,
          code: 'ALREADY_REVIEWED',
          error: 'SKU ini sudah direview SPV dan tidak dapat dihitung ulang dari mobile.',
        }, { status: 409 });
      }
    }

    // Stok sistem dihitung server-side per tanggal SO dengan cut-off presisi jam/menit.
    const cutoffAt = new Date();
    const stokSistem = await computeStokSistemAt(db, kodeBarang, tanggalSo, cutoffAt);
    const selisih = isOrderMode ? 0 : stokFisik - stokSistem;
    const namaBarang = String(body.namaBarang ?? '').trim() || sku.namaBarang;

    const inserted = await db.insert(stockOpname).values({
      periode,
      tanggalSo,
      kodeBarang,
      namaBarang,
      stokSistem: String(stokSistem),
      stokFisik: String(stokFisik),
      selisih: String(selisih),
      statusRekonsiliasi: isOrderMode ? 'OPEN' : 'PENDING',
      alasanSelisih,
      pic,
    }).returning(returningShape);

    const row = inserted[0];
    return NextResponse.json({
      ok: true,
      entity,
      row: row ? serializeOpnameRow(row, canViewResults) : null,
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal menyimpan stock opname.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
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

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const action = String(body.action ?? '').trim().toUpperCase();

    if (action === 'BULK_APPROVE_NO_DISCREPANCY') {
      // RBAC dicek paling awal sebelum validasi filter dan query DB.
      if (!canViewOpnameResults(session.role)) {
        return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat approve massal tanpa selisih.', 403);
      }

      const rawFilters = body.filters;
      if (rawFilters !== undefined && (rawFilters === null || typeof rawFilters !== 'object' || Array.isArray(rawFilters))) {
        return jsonError('filters tidak valid.');
      }
      const filters = (rawFilters ?? {}) as Record<string, unknown>;
      const allDates = filters.allDates === true || String(filters.allDates ?? '').trim().toLowerCase() === 'true';
      const periode = String(filters.periode ?? '').trim();
      const q = String(filters.q ?? '').trim();
      const rawFilterStatus = String(filters.status ?? '').trim().toUpperCase();

      if (!allDates && !/^\d{4}-\d{2}$/.test(periode)) {
        return jsonError('filters.periode harus format YYYY-MM.');
      }
      if (rawFilterStatus !== '' && rawFilterStatus !== 'ALL' && rawFilterStatus !== 'PENDING') {
        return jsonError('filters.status hanya boleh Semua/ALL atau PENDING.');
      }
      const statusFilter = rawFilterStatus === 'PENDING' ? 'PENDING' : null;
      const baseFilters = buildOpnameFilters({
        periode,
        allDates,
        q,
        statusFilter,
        isDiscrepFilter: false,
        countedFilter: null,
      });
      const candidateWhere = and(
        ...baseFilters.conditions,
        eq(stockOpname.statusRekonsiliasi, 'PENDING'),
        sql`${stockOpname.selisih} = 0`,
        sql`${stockOpname.stokFisik} is not null`,
        sql`${stockOpname.stokFisik} >= 0`,
      );
      const candidates = await db
        .select({
          id: stockOpname.id,
          kodeBarang: stockOpname.kodeBarang,
          tanggalSo: stockOpname.tanggalSo,
          stokFisik: stockOpname.stokFisik,
          alasanSelisih: stockOpname.alasanSelisih,
        })
        .from(stockOpname)
        .where(candidateWhere)
        .orderBy(stockOpname.id)
        .limit(MAX_BULK_APPROVE_ROWS + 1);

      if (candidates.length > MAX_BULK_APPROVE_ROWS) {
        return NextResponse.json({
          ok: false,
          code: 'TOO_MANY_ROWS',
          error: `Kandidat melebihi batas maksimal ${MAX_BULK_APPROVE_ROWS} baris per proses. Persempit filter terlebih dahulu.`,
          total: candidates.length,
        }, { status: 400 });
      }

      const approvalAt = new Date();
      const actor = session.namaLengkap || session.username;
      let approved = 0;
      let skipped = 0;
      let failed = 0;
      const skippedDetails: Array<{ id: number; kodeBarang: string; reason: string }> = [];
      const failedDetails: Array<{ id: number; kodeBarang: string; error: string }> = [];

      for (const candidate of candidates) {
        try {
          const stokFisik = candidate.stokFisik === null || candidate.stokFisik === undefined
            ? NaN
            : Number(candidate.stokFisik);
          if (!Number.isFinite(stokFisik) || stokFisik < 0) {
            skipped += 1;
            skippedDetails.push({ id: candidate.id, kodeBarang: candidate.kodeBarang, reason: 'STOK_FISIK_TIDAK_VALID' });
            continue;
          }

          const stokSistem = await computeStokSistemAt(db, candidate.kodeBarang, candidate.tanggalSo, approvalAt);
          const selisihBaru = stokFisik - stokSistem;
          if (selisihBaru !== 0) {
            skipped += 1;
            skippedDetails.push({ id: candidate.id, kodeBarang: candidate.kodeBarang, reason: 'SELISIH_SETELAH_RESYNC' });
            continue;
          }

          const existingReason = String(candidate.alasanSelisih ?? '').trim();
          const updated = await db
            .update(stockOpname)
            .set({
              statusRekonsiliasi: 'APPROVED',
              stokSistem: String(stokSistem),
              selisih: '0',
              picApprove: actor,
              tanggalApprove: approvalAt,
              alasanSelisih: existingReason || BULK_APPROVE_NO_DISCREPANCY_REASON,
            })
            .where(and(eq(stockOpname.id, candidate.id), eq(stockOpname.statusRekonsiliasi, 'PENDING')))
            .returning({ id: stockOpname.id });

          if (updated.length === 0) {
            skipped += 1;
            skippedDetails.push({ id: candidate.id, kodeBarang: candidate.kodeBarang, reason: 'STATUS_BERUBAH' });
            continue;
          }
          approved += 1;
        } catch (error) {
          failed += 1;
          failedDetails.push({
            id: candidate.id,
            kodeBarang: candidate.kodeBarang,
            error: error instanceof Error ? error.message : 'Gagal approve baris.',
          });
        }
      }

      return NextResponse.json({
        ok: true,
        total: candidates.length,
        approved,
        skipped,
        failed,
        skippedDetails,
        failedDetails,
      });
    }

    const id = Number(body.id);
    if (!Number.isFinite(id)) return jsonError('id opname wajib diisi.');

    const canViewResults = canViewOpnameResults(session.role);
    if (action === 'CANCEL_APPROVE') {
      if (!canViewResults) {
        return jsonError('Hanya SPV/HOD yang dapat membatalkan approve.', 403);
      }
    } else if (action === 'EDIT') {
      if (!canCountOpname(session.role)) {
        return jsonError('Akses ditolak. Role Anda tidak dapat menginput hasil hitung fisik stock opname.', 403);
      }
    } else if (!canViewResults) {
      return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat memproses hasil stock opname.', 403);
    }

    const existing = await db.select().from(stockOpname).where(eq(stockOpname.id, id)).limit(1);
    const row = existing[0];
    if (!row) return jsonError('Data opname tidak ditemukan.', 404);
    const currentStatus = String(row.statusRekonsiliasi).toUpperCase();
    const isEditAction = action === 'EDIT';
    const isCancelApprove = action === 'CANCEL_APPROVE';
    const editableStatuses = isEditAction ? ['OPEN', 'PENDING', 'DISCREPANCY'] : isCancelApprove ? ['APPROVED'] : ['OPEN', 'PENDING'];
    if (!editableStatuses.includes(currentStatus)) {
      if (isCancelApprove) {
        return jsonError(`Hanya baris berstatus APPROVED yang dapat dibatalkan approve (status saat ini: ${currentStatus || '-'}).`, 400);
      }
      return jsonError(`Opname sudah berstatus ${row.statusRekonsiliasi}, tidak bisa diubah.`, 409);
    }

    const actor = session.namaLengkap || session.username;
    const returningShape = {
      id: stockOpname.id,
      periode: stockOpname.periode,
      tanggalSo: stockOpname.tanggalSo,
      kodeBarang: stockOpname.kodeBarang,
      namaBarang: stockOpname.namaBarang,
      stokSistem: stockOpname.stokSistem,
      stokFisik: stockOpname.stokFisik,
      selisih: stockOpname.selisih,
      statusRekonsiliasi: stockOpname.statusRekonsiliasi,
      alasanSelisih: stockOpname.alasanSelisih,
      pic: stockOpname.pic,
      picDiscrep: stockOpname.picDiscrep,
      tanggalDiscrep: stockOpname.tanggalDiscrep,
      picApprove: stockOpname.picApprove,
      tanggalApprove: stockOpname.tanggalApprove,
    };

    // Aksi EDIT hasil hitung fisik (counter role, selama OPEN/PENDING/DISCREPANCY).
    if (isEditAction) {
      const stokFisik = normalizeNumber(body.stokFisik, NaN);
      if (!Number.isFinite(stokFisik) || stokFisik < 0) return jsonError('stokFisik harus berupa angka >= 0.');
      const countedBefore = isRowCounted(currentStatus);
      const hasDiscrepancy = currentStatus === 'DISCREPANCY' || (countedBefore && toNum(row.selisih) !== 0);
      const isDiscrepRecount = hasDiscrepancy;
      // Cut-off presisi jam/menit saat edit/hitung ulang.
      const cutoffAt = new Date();
      const stokSistem = await computeStokSistemAt(db, row.kodeBarang, row.tanggalSo, cutoffAt);
      const updated = await db.update(stockOpname).set({
        stokSistem: String(stokSistem),
        stokFisik: String(stokFisik),
        selisih: String(stokFisik - stokSistem),
        statusRekonsiliasi: 'PENDING',
        alasanSelisih: body.alasanSelisih !== undefined ? (String(body.alasanSelisih ?? '').trim() || null) : row.alasanSelisih,
        // DISCREPANCY/selisih recount: PIC awal dipertahankan, PIC discrep dicatat terpisah.
        pic: isDiscrepRecount ? row.pic : actor,
        picDiscrep: isDiscrepRecount ? actor : row.picDiscrep,
        tanggalDiscrep: isDiscrepRecount ? cutoffAt : row.tanggalDiscrep,
      }).where(eq(stockOpname.id, id)).returning(returningShape);
      const updatedRow = updated[0];
      return NextResponse.json({ ok: true, entity, row: updatedRow ? serializeOpnameRow(updatedRow, canViewResults) : null });
    }

    if (isCancelApprove) {
      const updated = await db.update(stockOpname).set({
        statusRekonsiliasi: 'PENDING',
        // Pertahankan PIC awal/discrep dan alasan; hapus jejak approval agar bisa direview ulang.
        picApprove: null,
        tanggalApprove: null,
      }).where(eq(stockOpname.id, id)).returning(returningShape);
      const updatedRow = updated[0];
      return NextResponse.json({ ok: true, entity, row: updatedRow ? serializeOpnameRow(updatedRow, canViewResults) : null });
    }

    // Aksi RESYNC stok sistem dari mutasi pada tanggal SO (tanpa ubah status).
    if (action === 'RESYNC') {
      const cutoffAt = resolveCutoffAt(row);
      const stokSistem = await computeStokSistemAt(db, row.kodeBarang, row.tanggalSo, cutoffAt);
      const updated = await db.update(stockOpname).set({
        stokSistem: String(stokSistem),
        selisih: String(toNum(row.stokFisik) - stokSistem),
        pic: actor,
      }).where(eq(stockOpname.id, id)).returning(returningShape);
      const updatedRow = updated[0];
      return NextResponse.json({ ok: true, entity, row: updatedRow ? serializeOpnameRow(updatedRow, canViewResults) : null });
    }

    const rawNextStatus = body.statusRekonsiliasi ?? body.status;
    let nextStatus = String(rawNextStatus ?? '').trim().toUpperCase();
    if (!nextStatus) {
      if (action === 'CANCEL') nextStatus = 'CANCELLED';
      else if (action === 'DISCREPANCY') nextStatus = 'DISCREPANCY';
      else if (action === 'REJECT' || action === 'REJECTED') nextStatus = 'REJECTED';
      else nextStatus = 'APPROVED';
    }
    if (!['APPROVED', 'CANCELLED', 'DISCREPANCY', 'REJECTED'].includes(nextStatus)) {
      return jsonError('Status rekonsiliasi tujuan harus APPROVED, CANCELLED, DISCREPANCY, atau REJECTED.');
    }
    const alasanSelisih = String(body.alasanSelisih ?? '').trim();
    if (nextStatus === 'APPROVED' && !alasanSelisih) return jsonError('alasanSelisih wajib diisi saat approval.');

    let stokSistem = toNum(row.stokSistem);
    let selisih = toNum(row.selisih);
    if (nextStatus === 'APPROVED' && body.resync === true) {
      // Sinkronkan ulang tepat sebelum approve: cut-off jam/menit saat approval.
      const cutoffAt = new Date();
      stokSistem = await computeStokSistemAt(db, row.kodeBarang, row.tanggalSo, cutoffAt);
      selisih = toNum(row.stokFisik) - stokSistem;
    }

    const updated = await db
      .update(stockOpname)
      .set({
        statusRekonsiliasi: nextStatus,
        alasanSelisih: alasanSelisih || row.alasanSelisih || null,
        // Jangan timpa PIC hitung awal/discrep. Simpan PIC approve terpisah.
        ...(nextStatus === 'APPROVED'
          ? { picApprove: actor, tanggalApprove: new Date() }
          : {}),
        stokSistem: String(stokSistem),
        selisih: String(selisih),
      })
      .where(eq(stockOpname.id, id))
      .returning(returningShape);

    const updatedRow = updated[0];
    return NextResponse.json({ ok: true, entity, row: updatedRow ? serializeOpnameRow(updatedRow, canViewResults) : null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal memperbarui rekonsiliasi opname.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
