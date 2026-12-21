import { desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { getWarehouseDb } from '@/db';
import { stockOpname } from '@/db/schema/warehouse';
import { getSessionFromCookies } from '@/lib/server-auth';
import { normalizeMonthFilter } from '@/lib/warehouse';

function getCurrentMonthWita() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit' }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${y}-${m}`;
}

function jsonError(message: string, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

const MANAGERIAL_ROLES = new Set(['SPV', 'SUPERVISOR', 'HOD', 'SUPER_ADMIN']);

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

export async function GET(request: Request) {
  try {
    const session = await getSessionFromCookies();
    if (!session) return jsonError('Belum login.', 401);
    const role = String(session.role || '').trim().toUpperCase();
    if (!MANAGERIAL_ROLES.has(role)) {
      return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD/SUPER_ADMIN yang dapat mengakses Monitoring SO.', 403);
    }

    const url = new URL(request.url);
    const entityRaw = String(url.searchParams.get('entity') || 'ALL').trim().toUpperCase();
    const entity: 'ALL' | 'EPIC' | 'GEA' = entityRaw === 'EPIC' || entityRaw === 'GEA' ? entityRaw : 'ALL';
    const periode = normalizeMonthFilter(url.searchParams.get('periode')) || getCurrentMonthWita();
    const entities: Array<'EPIC' | 'GEA'> = entity === 'ALL' ? ['EPIC', 'GEA'] : [entity];

    const rows: any[] = [];
    for (const ent of entities) {
      const db = getWarehouseDb(ent);
      const list = await db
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
        .where(eq(stockOpname.periode, periode))
        .orderBy(desc(stockOpname.tanggalSo), desc(stockOpname.id));

      for (const r of list) {
        rows.push({
          entity: ent,
          id: r.id,
          periode: r.periode,
          tanggalSo: r.tanggalSo,
          kodeBarang: r.kodeBarang,
          namaBarang: r.namaBarang || '-',
          stokSistem: toNum(r.stokSistem),
          stokFisik: toNum(r.stokFisik),
          selisih: toNum(r.selisih),
          statusRekonsiliasi: String(r.statusRekonsiliasi || 'OPEN').toUpperCase(),
          alasanSelisih: r.alasanSelisih || '',
          pic: r.pic || '',
        });
      }
    }

    rows.sort((a, b) => String(b.tanggalSo).localeCompare(String(a.tanggalSo)) || b.id - a.id);

    const totalRows = rows.length;
    const pendingApproval = rows.filter((r) => ['OPEN', 'PENDING', 'PENDING_APPROVAL'].includes(r.statusRekonsiliasi)).length;
    const approved = rows.filter((r) => ['APPROVED', 'SELESAI', 'DONE', 'RECONCILED'].includes(r.statusRekonsiliasi)).length;
    const matched = rows.filter((r) => Math.abs(toNum(r.selisih)) === 0).length;
    const akurasi = totalRows > 0 ? (matched / totalRows) * 100 : 0;
    const totalSelisihFisik = rows.reduce((sum, r) => sum + Math.abs(toNum(r.selisih)), 0);

    return NextResponse.json({
      ok: true,
      filters: { entity, periode },
      summary: {
        totalRows,
        pendingApproval,
        approved,
        akurasi,
        totalSelisihFisik,
      },
      rows,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json(
      {
        ok: false,
        error: 'Gagal memuat data Monitoring SO.',
        detail: process.env.NODE_ENV === 'production' ? undefined : message,
      },
      { status: 500 }
    );
  }
}
