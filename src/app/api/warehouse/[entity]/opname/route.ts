import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { masterBarang, stockOpname } from '@/db/schema/warehouse';
import { computeStokSistemAt } from '@/lib/stock-balance';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso } from '@/lib/warehouse';
import { canManageUsers } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function isViewer(role: unknown): boolean {
  return String(role ?? '').trim().toUpperCase() === 'VIEWER';
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity } = ctx;

    const url = new URL(request.url);
    const periode = (url.searchParams.get('periode') || '').trim(); // YYYY-MM
    const allDates = String(url.searchParams.get('allDates') || '').toLowerCase() === 'true';
    const q = (url.searchParams.get('q') || '').trim();
    const rawStatus = (url.searchParams.get('status') || '').trim().toUpperCase();
    let statusFilter: string | null = null;
    if (rawStatus && rawStatus !== 'ALL') {
      if (!['OPEN', 'PENDING', 'APPROVED', 'CANCELLED'].includes(rawStatus)) {
        return jsonError('Parameter status tidak valid. Gunakan ALL, OPEN, PENDING, APPROVED, atau CANCELLED.');
      }
      statusFilter = rawStatus;
    }
    const pageRaw = Math.trunc(Number(url.searchParams.get('page') || 1));
    const page = Number.isFinite(pageRaw) && pageRaw > 0 ? pageRaw : 1;
    const sizeRaw = Math.trunc(Number(url.searchParams.get('pageSize') || 10));
    const pageSize = Number.isFinite(sizeRaw) && sizeRaw > 0 ? Math.min(50, sizeRaw) : 10;

    // Filter periode dipakai untuk rows DAN agregat (kecuali allDates=true).
    const dateConditions = [] as any[];
    if (!allDates && /^\d{4}-\d{2}$/.test(periode)) dateConditions.push(eq(stockOpname.periode, periode));
    const dateWhere = dateConditions.length > 0 ? and(...dateConditions) : undefined;

    const conditions = [...dateConditions];
    if (statusFilter) conditions.push(eq(stockOpname.statusRekonsiliasi, statusFilter));
    if (q) {
      const like = `%${q}%`;
      conditions.push(or(ilike(stockOpname.kodeBarang, like), ilike(stockOpname.namaBarang, like), ilike(stockOpname.pic, like)));
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [rows, statusGroups, kpiRows, totalRows] = await Promise.all([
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
        })
        .from(stockOpname)
        .where(whereClause)
        .orderBy(desc(stockOpname.tanggalSo), desc(stockOpname.id))
        .limit(pageSize)
        .offset((page - 1) * pageSize),
      // Counts per status (tanpa status/q) agar badge semua tab akurat.
      db
        .select({ status: stockOpname.statusRekonsiliasi, total: sql<number>`count(*)::int` })
        .from(stockOpname)
        .where(dateWhere)
        .groupBy(stockOpname.statusRekonsiliasi),
      db
        .select({
          totalSelisihApproved: sql<string>`coalesce(sum(${stockOpname.selisih}) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'), 0)`,
        })
        .from(stockOpname)
        .where(dateWhere),
      db.select({ total: sql<number>`count(*)::int` }).from(stockOpname).where(whereClause),
    ]);

    const counts = { OPEN: 0, APPROVED: 0, CANCELLED: 0, ALL: 0 };
    for (const g of statusGroups) {
      const key = String(g.status || '').toUpperCase();
      const total = toNum(g.total);
      counts.ALL += total;
      if (key === 'OPEN' || key === 'PENDING') counts.OPEN += total;
      else if (key === 'APPROVED' || key === 'CANCELLED') counts[key] += total;
    }
    const kpi = {
      totalOpname: counts.ALL,
      openCount: counts.OPEN,
      approvedCount: counts.APPROVED,
      totalSelisihApproved: toNum(kpiRows[0]?.totalSelisihApproved),
    };
    const totalRowsCount = toNum(totalRows[0]?.total);
    const totalPages = Math.max(1, Math.ceil(totalRowsCount / pageSize));

    return NextResponse.json({
      ok: true,
      entity,
      filters: { periode: periode || null, allDates, status: statusFilter, q },
      kpi,
      counts,
      pagination: { page, pageSize, totalRows: totalRowsCount, totalPages },
      rows: rows.map((r) => ({
        ...r,
        stokSistem: toNum(r.stokSistem),
        stokFisik: toNum(r.stokFisik),
        selisih: toNum(r.selisih),
      })),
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
    if (isViewer(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat membuat stock opname.', 403);

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const kodeBarang = String(body.kodeBarang ?? '').trim();
    const periode = String(body.periode ?? '').trim() || getTodayWitaIso().slice(0, 7);
    const tanggalSo = normalizeDateToWitaIso(body.tanggalSo) || getTodayWitaIso();
    const stokFisik = normalizeNumber(body.stokFisik, NaN);
    const alasanSelisih = String(body.alasanSelisih ?? '').trim() || null;

    if (!kodeBarang) return jsonError('kodeBarang wajib diisi.');
    if (!/^\d{4}-\d{2}$/.test(periode)) return jsonError('periode harus format YYYY-MM.');
    if (!Number.isFinite(stokFisik)) return jsonError('stokFisik tidak valid.');

    const skuRows = await db
      .select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang })
      .from(masterBarang)
      .where(eq(masterBarang.kodeBarang, kodeBarang))
      .limit(1);
    const sku = skuRows[0];
    if (!sku) return jsonError(`SKU ${kodeBarang} tidak ditemukan.`, 404);

    // Stok sistem dihitung server-side per tanggal SO (tidak mempercayai input client).
    const stokSistem = await computeStokSistemAt(db, kodeBarang, tanggalSo);
    const selisih = stokFisik - stokSistem;
    const namaBarang = String(body.namaBarang ?? '').trim() || sku.namaBarang;
    const pic = session.namaLengkap || session.username;

    const inserted = await db.insert(stockOpname).values({
      periode,
      tanggalSo,
      kodeBarang,
      namaBarang,
      stokSistem: String(stokSistem),
      stokFisik: String(stokFisik),
      selisih: String(selisih),
      statusRekonsiliasi: 'OPEN',
      alasanSelisih,
      pic,
    }).returning({
      id: stockOpname.id,
      periode: stockOpname.periode,
      tanggalSo: stockOpname.tanggalSo,
      kodeBarang: stockOpname.kodeBarang,
      namaBarang: stockOpname.namaBarang,
      stokSistem: stockOpname.stokSistem,
      stokFisik: stockOpname.stokFisik,
      selisih: stockOpname.selisih,
      statusRekonsiliasi: stockOpname.statusRekonsiliasi,
      pic: stockOpname.pic,
    });

    const row = inserted[0];
    return NextResponse.json({
      ok: true,
      entity,
      row: row ? { ...row, stokSistem: toNum(row.stokSistem), stokFisik: toNum(row.stokFisik), selisih: toNum(row.selisih) } : null,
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

    const id = Number(body.id);
    if (!Number.isFinite(id)) return jsonError('id opname wajib diisi.');

    const existing = await db.select().from(stockOpname).where(eq(stockOpname.id, id)).limit(1);
    const row = existing[0];
    if (!row) return jsonError('Data opname tidak ditemukan.', 404);
    if (!['OPEN', 'PENDING'].includes(String(row.statusRekonsiliasi).toUpperCase())) {
      return jsonError(`Opname sudah berstatus ${row.statusRekonsiliasi}, tidak bisa diubah.`, 409);
    }

    const actor = session.namaLengkap || session.username;
    const returningShape = {
      id: stockOpname.id,
      periode: stockOpname.periode,
      tanggalSo: stockOpname.tanggalSo,
      kodeBarang: stockOpname.kodeBarang,
      stokSistem: stockOpname.stokSistem,
      stokFisik: stockOpname.stokFisik,
      selisih: stockOpname.selisih,
      statusRekonsiliasi: stockOpname.statusRekonsiliasi,
      alasanSelisih: stockOpname.alasanSelisih,
      pic: stockOpname.pic,
    };
    const action = String(body.action ?? '').trim().toUpperCase();

    // Aksi EDIT hasil hitung fisik (staff selain VIEWER, selama OPEN/PENDING).
    if (action === 'EDIT') {
      if (isViewer(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat mengubah stock opname.', 403);
      const stokFisik = normalizeNumber(body.stokFisik, NaN);
      if (!Number.isFinite(stokFisik)) return jsonError('stokFisik tidak valid.');
      const updated = await db.update(stockOpname).set({
        stokFisik: String(stokFisik),
        selisih: String(stokFisik - toNum(row.stokSistem)),
        alasanSelisih: body.alasanSelisih !== undefined ? (String(body.alasanSelisih ?? '').trim() || null) : row.alasanSelisih,
        pic: actor,
      }).where(eq(stockOpname.id, id)).returning(returningShape);
      return NextResponse.json({ ok: true, entity, row: updated[0] ?? null });
    }

    // Aksi RESYNC stok sistem dari mutasi pada tanggal SO (tanpa ubah status).
    if (action === 'RESYNC') {
      if (!canManageUsers(session.role)) return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD/SUPER_ADMIN yang dapat re-sync opname.', 403);
      const stokSistem = await computeStokSistemAt(db, row.kodeBarang, row.tanggalSo);
      const updated = await db.update(stockOpname).set({
        stokSistem: String(stokSistem),
        selisih: String(toNum(row.stokFisik) - stokSistem),
        pic: actor,
      }).where(eq(stockOpname.id, id)).returning(returningShape);
      return NextResponse.json({ ok: true, entity, row: updated[0] ?? null });
    }

    if (!canManageUsers(session.role)) {
      return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD/SUPER_ADMIN yang dapat menyetujui/membatalkan opname.', 403);
    }

    const nextStatus = String(body.statusRekonsiliasi ?? body.status ?? 'APPROVED').trim().toUpperCase();
    const alasanSelisih = String(body.alasanSelisih ?? '').trim();
    if (nextStatus !== 'APPROVED' && nextStatus !== 'CANCELLED') return jsonError('Status rekonsiliasi tujuan harus APPROVED atau CANCELLED.');
    if (nextStatus === 'APPROVED' && !alasanSelisih) return jsonError('alasanSelisih wajib diisi saat approval.');

    let stokSistem = toNum(row.stokSistem);
    let selisih = toNum(row.selisih);
    if (nextStatus === 'APPROVED' && body.resync === true) {
      stokSistem = await computeStokSistemAt(db, row.kodeBarang, row.tanggalSo);
      selisih = toNum(row.stokFisik) - stokSistem;
    }

    const updated = await db
      .update(stockOpname)
      .set({
        statusRekonsiliasi: nextStatus,
        alasanSelisih: alasanSelisih || row.alasanSelisih || null,
        pic: actor,
        stokSistem: String(stokSistem),
        selisih: String(selisih),
      })
      .where(eq(stockOpname.id, id))
      .returning(returningShape);

    return NextResponse.json({ ok: true, entity, row: updated[0] ?? null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal memperbarui rekonsiliasi opname.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
