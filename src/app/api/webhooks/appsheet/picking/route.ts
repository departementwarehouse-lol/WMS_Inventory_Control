import { timingSafeEqual } from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { getWarehouseDb } from '@/db';
import { outboundLog } from '@/db/schema/warehouse';
import { normalizeWarehouseEntity } from '@/lib/entity';
import { normalizeDateToWitaIso } from '@/lib/normalize';
import { getTodayWitaIso, isIsoDateString } from '@/lib/warehouse';

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

/**
 * Webhook integrasi AppSheet — event PIC Picking.
 * Autentikasi: header `x-api-key` dicocokkan dengan env APPSHEET_API_KEY.
 * Body: { entity: "EPIC"|"GEA", no_do, kode_barang?, pic_picking, tanggal_pick?, status? }
 */
export async function POST(request: Request) {
  try {
    const expectedKey = (process.env.APPSHEET_API_KEY || '').trim();
    if (!expectedKey) {
      return jsonError('Webhook belum dikonfigurasi. Set environment variable APPSHEET_API_KEY.', 503);
    }

    const providedKey = (request.headers.get('x-api-key') || '').trim();
    if (!providedKey || !safeEqual(providedKey, expectedKey)) {
      return jsonError('API key tidak valid.', 401);
    }

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return jsonError('Body JSON tidak valid.', 400);
    }

    const entityRaw = String(body.entity ?? '').trim();
    if (!entityRaw) return jsonError('entity wajib diisi (EPIC atau GEA).', 400);
    let entity: ReturnType<typeof normalizeWarehouseEntity>;
    try {
      entity = normalizeWarehouseEntity(entityRaw);
    } catch {
      return jsonError('entity tidak valid. Gunakan EPIC atau GEA.', 400);
    }

    const noDo = String(body.no_do ?? '').trim();
    const picPicking = String(body.pic_picking ?? '').trim();
    const kodeBarang = body.kode_barang === undefined || body.kode_barang === null
      ? ''
      : String(body.kode_barang).trim();

    if (!noDo) return jsonError('no_do wajib diisi.', 400);
    if (!picPicking) return jsonError('pic_picking wajib diisi.', 400);

    const statusRaw = body.status === undefined || body.status === null || String(body.status).trim() === ''
      ? 'PICKED'
      : String(body.status).trim().toUpperCase();
    if (statusRaw !== 'PICKED') {
      return jsonError('status hanya mendukung PICKED pada webhook picking.', 400);
    }

    let tanggalPick = getTodayWitaIso();
    const tanggalRaw = body.tanggal_pick === undefined || body.tanggal_pick === null
      ? ''
      : String(body.tanggal_pick).trim();
    if (tanggalRaw) {
      const parsed = normalizeDateToWitaIso(tanggalRaw);
      if (!parsed || !isIsoDateString(parsed)) {
        return jsonError('tanggal_pick tidak valid. Gunakan format YYYY-MM-DD.', 400);
      }
      tanggalPick = parsed;
    }

    const db = getWarehouseDb(entity);
    const matchWhere = kodeBarang
      ? and(eq(outboundLog.noDo, noDo), eq(outboundLog.kodeBarang, kodeBarang))
      : eq(outboundLog.noDo, noDo);

    const matchedRows = await db
      .select({ id: outboundLog.id, status: outboundLog.status, kodeBarang: outboundLog.kodeBarang })
      .from(outboundLog)
      .where(matchWhere);

    if (matchedRows.length === 0) {
      return jsonError(
        `Data outbound untuk no_do ${noDo}${kodeBarang ? ` dan kode_barang ${kodeBarang}` : ''} tidak ditemukan.`,
        404
      );
    }

    const updatableIds = matchedRows
      .filter((r: any) => {
        const s = String(r.status ?? '').trim().toUpperCase();
        return s === 'DRAFT' || s === 'PICKED';
      })
      .map((r: any) => Number(r.id));

    let updated = 0;
    if (updatableIds.length > 0) {
      const updatedRows = await db
        .update(outboundLog)
        .set({ pic: picPicking, tanggalPick, status: 'PICKED' })
        .where(inArray(outboundLog.id, updatableIds))
        .returning({ id: outboundLog.id });
      updated = updatedRows.length;
    }

    return NextResponse.json({
      ok: true,
      entity,
      no_do: noDo,
      kode_barang: kodeBarang || null,
      pic_picking: picPicking,
      tanggal_pick: tanggalPick,
      status: 'PICKED',
      matched: matchedRows.length,
      updated,
      skipped: matchedRows.length - updated,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[webhooks/appsheet/picking] POST failed:', error);
    return NextResponse.json(
      {
        ok: false,
        error: 'Gagal memproses webhook picking.',
        detail: process.env.NODE_ENV === 'production' ? undefined : message,
      },
      { status: 500 }
    );
  }
}
