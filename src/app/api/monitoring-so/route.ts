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

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

export async function GET(request: Request) {
  try {
    const session = await getSessionFromCookies().catch(() => null);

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
          picDiscrep: stockOpname.picDiscrep,
          tanggalDiscrep: stockOpname.tanggalDiscrep,
          picApprove: stockOpname.picApprove,
          tanggalApprove: stockOpname.tanggalApprove,
        })
        .from(stockOpname)
        .where(eq(stockOpname.periode, periode))
        .orderBy(desc(stockOpname.tanggalSo), desc(stockOpname.id));

      for (const r of list) {
        const status = String(r.statusRekonsiliasi || 'OPEN').trim().toUpperCase();
        const selisih = toNum(r.selisih);
        const isCounted = status !== 'OPEN';
        rows.push({
          entity: ent,
          id: r.id,
          periode: r.periode,
          tanggalSo: r.tanggalSo,
          kodeBarang: r.kodeBarang,
          namaBarang: r.namaBarang || '-',
          stokSistem: toNum(r.stokSistem),
          stokFisik: toNum(r.stokFisik),
          selisih,
          statusRekonsiliasi: status,
          hasDiscrepancy: status === 'DISCREPANCY' || (isCounted && selisih !== 0),
          alasanSelisih: r.alasanSelisih || '',
          pic: r.pic || '',
          picDiscrep: r.picDiscrep || '',
          tanggalDiscrep: r.tanggalDiscrep ? new Date(r.tanggalDiscrep).toISOString() : null,
          picApprove: r.picApprove || '',
          tanggalApprove: r.tanggalApprove ? new Date(r.tanggalApprove).toISOString() : null,
        });
      }
    }

    rows.sort((a, b) => String(b.tanggalSo).localeCompare(String(a.tanggalSo)) || b.id - a.id);

    const totalRows = rows.length;
    const open = rows.filter((r) => r.statusRekonsiliasi === 'OPEN').length;
    const pending = rows.filter((r) => ['PENDING', 'PENDING_APPROVAL'].includes(r.statusRekonsiliasi)).length;
    const approved = rows.filter((r) => ['APPROVED', 'SELESAI', 'DONE', 'RECONCILED'].includes(r.statusRekonsiliasi)).length;
    const rejected = rows.filter((r) => ['REJECTED', 'REJECT'].includes(r.statusRekonsiliasi)).length;
    const cancelled = rows.filter((r) => r.statusRekonsiliasi === 'CANCELLED').length;
    const discrepancy = rows.filter((r) => {
      const s = r.statusRekonsiliasi;
      return s === 'DISCREPANCY' || (!['OPEN', 'CANCELLED', 'REJECTED'].includes(s) && toNum(r.selisih) !== 0);
    }).length;
    const validCountedRows = rows.filter((r) => !['OPEN', 'CANCELLED', 'REJECTED'].includes(r.statusRekonsiliasi));
    const countedValid = validCountedRows.length;
    const matched = validCountedRows.filter((r) => Math.abs(toNum(r.selisih)) === 0).length;
    const accuracyPct = countedValid > 0 ? (matched / countedValid) * 100 : 0;
    const akurasi = accuracyPct;
    const totalStokSistemCounted = validCountedRows.reduce((sum, r) => sum + toNum(r.stokSistem), 0);
    const totalAbsSelisihCounted = validCountedRows.reduce((sum, r) => sum + Math.abs(toNum(r.selisih)), 0);
    const totalSelisihFisik = totalAbsSelisihCounted;
    const qtyAccuracyPct = totalStokSistemCounted > 0
      ? Math.max(0, (1 - totalAbsSelisihCounted / totalStokSistemCounted) * 100)
      : (countedValid > 0 && totalAbsSelisihCounted === 0 ? 100 : 0);

    const responseRows = session
      ? rows
      : rows.map((row) => {
          const {
            id,
            pic,
            picDiscrep,
            picApprove,
            tanggalDiscrep,
            tanggalApprove,
            alasanSelisih,
            ...safeRow
          } = row;
          void id;
          void pic;
          void picDiscrep;
          void picApprove;
          void tanggalDiscrep;
          void tanggalApprove;
          void alasanSelisih;
          return safeRow;
        });

    return NextResponse.json({
      ok: true,
      filters: { entity, periode },
      summary: {
        totalRows,
        open,
        pending,
        // Kompatibilitas key lama: hanya PENDING (OPEN tidak lagi dicampur).
        pendingApproval: pending,
        discrepancy,
        approved,
        rejected,
        cancelled,
        countedValid,
        matched,
        accuracyPct,
        akurasi,
        qtyAccuracyPct,
        totalStokSistemCounted,
        totalAbsSelisihCounted,
        totalSelisihFisik,
      },
      rows: responseRows,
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
