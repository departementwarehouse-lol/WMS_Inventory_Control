import { and, desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { masterBarang, stockOpname } from '@/db/schema/warehouse';
import { normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso } from '@/lib/warehouse';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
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
    const limit = Math.min(300, Math.max(1, Number(url.searchParams.get('limit') || 200)));

    const whereClause = /^\d{4}-\d{2}$/.test(periode) ? eq(stockOpname.periode, periode) : undefined;

    const rows = await db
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
      .limit(limit);

    return NextResponse.json({
      ok: true,
      entity,
      filters: { periode: periode || null },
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

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const kodeBarang = String(body.kodeBarang ?? '').trim();
    const periode = String(body.periode ?? '').trim() || getTodayWitaIso().slice(0, 7);
    const tanggalSo = String(body.tanggalSo ?? '').trim() || getTodayWitaIso();
    const stokSistem = normalizeNumber(body.stokSistem, NaN);
    const stokFisik = normalizeNumber(body.stokFisik, NaN);
    const alasanSelisih = String(body.alasanSelisih ?? '').trim() || null;

    if (!kodeBarang) return jsonError('kodeBarang wajib diisi.');
    if (!/^\d{4}-\d{2}$/.test(periode)) return jsonError('periode harus format YYYY-MM.');
    if (!Number.isFinite(stokSistem)) return jsonError('stokSistem tidak valid.');
    if (!Number.isFinite(stokFisik)) return jsonError('stokFisik tidak valid.');

    const skuRows = await db
      .select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang })
      .from(masterBarang)
      .where(eq(masterBarang.kodeBarang, kodeBarang))
      .limit(1);
    const sku = skuRows[0];
    if (!sku) return jsonError(`SKU ${kodeBarang} tidak ditemukan.`, 404);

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

    if (session.role !== 'SPV') {
      return jsonError('Hanya SPV yang dapat menyetujui rekonsiliasi opname.', 403);
    }

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const id = Number(body.id);
    const nextStatus = String(body.statusRekonsiliasi ?? body.status ?? 'APPROVED').trim().toUpperCase();
    const alasanSelisih = String(body.alasanSelisih ?? '').trim();

    if (!Number.isFinite(id)) return jsonError('id opname wajib diisi.');
    if (nextStatus !== 'APPROVED') return jsonError('Status rekonsiliasi tujuan harus APPROVED.');
    if (!alasanSelisih) return jsonError('alasanSelisih wajib diisi saat approval.');

    const existing = await db.select().from(stockOpname).where(eq(stockOpname.id, id)).limit(1);
    const row = existing[0];
    if (!row) return jsonError('Data opname tidak ditemukan.', 404);
    if (String(row.statusRekonsiliasi).toUpperCase() !== 'OPEN') {
      return jsonError(`Opname sudah berstatus ${row.statusRekonsiliasi}, tidak bisa diubah.`, 409);
    }

    const updated = await db
      .update(stockOpname)
      .set({
        statusRekonsiliasi: 'APPROVED',
        alasanSelisih,
        pic: session.namaLengkap || session.username,
      })
      .where(eq(stockOpname.id, id))
      .returning({
        id: stockOpname.id,
        periode: stockOpname.periode,
        kodeBarang: stockOpname.kodeBarang,
        statusRekonsiliasi: stockOpname.statusRekonsiliasi,
        alasanSelisih: stockOpname.alasanSelisih,
        pic: stockOpname.pic,
      });

    return NextResponse.json({ ok: true, entity, row: updated[0] ?? null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      { ok: false, error: 'Gagal memperbarui rekonsiliasi opname.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
