import { timingSafeEqual } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { getWarehouseDb } from '@/db';
import { inboundLog } from '@/db/schema/warehouse';
import { normalizeWarehouseEntity } from '@/lib/entity';
import { normalizeNumber } from '@/lib/normalize';

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function jsonError(message: string, status: number) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

function toNum(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

const ALLOWED_QC = new Set(['PENDING_QC', 'PENDING_PUTAWAY', 'PASSED', 'PARTIAL', 'REJECTED', 'PUTAWAY_COMPLETED', 'RECEIVED']);

/**
 * Webhook integrasi AppSheet — event Putaway Inbound.
 * Autentikasi: header `x-api-key` dicocokkan dengan env APPSHEET_API_KEY.
 * Body: { entity: "EPIC"|"GEA", id?, no_dokumen?, kode_barang?, qty_lolos_qc?, qty_reject?, status_qc?, catatan? }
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

    const idRaw = body.id === undefined || body.id === null || body.id === '' ? null : Number(body.id);
    const noDokumen = String(body.no_dokumen ?? '').trim();
    const kodeBarang = String(body.kode_barang ?? '').trim();
    if ((idRaw === null || !Number.isFinite(idRaw)) && !noDokumen) {
      return jsonError('id atau no_dokumen wajib diisi.', 400);
    }

    const qtyLolosQc = toNum(body.qty_lolos_qc);
    const qtyReject = toNum(body.qty_reject);
    const statusQcRaw = body.status_qc === undefined || body.status_qc === null ? '' : String(body.status_qc).trim().toUpperCase();
    const catatan = body.catatan === undefined || body.catatan === null ? undefined : String(body.catatan);

    if (statusQcRaw && !ALLOWED_QC.has(statusQcRaw)) {
      return jsonError('status_qc tidak valid.', 400);
    }
    if (qtyLolosQc !== null && qtyLolosQc < 0) return jsonError('qty_lolos_qc tidak boleh negatif.', 400);
    if (qtyReject !== null && qtyReject < 0) return jsonError('qty_reject tidak boleh negatif.', 400);

    const db = getWarehouseDb(entity);

    let targetId: number | null = null;
    if (idRaw !== null && Number.isFinite(idRaw)) {
      targetId = idRaw;
    } else {
      const conditions: any[] = [eq(inboundLog.noDokumen, noDokumen)];
      if (kodeBarang) conditions.push(eq(inboundLog.kodeBarang, kodeBarang));
      const matches = await db
        .select({ id: inboundLog.id })
        .from(inboundLog)
        .where(and(...conditions))
        .orderBy(desc(inboundLog.id))
        .limit(2);
      if (matches.length === 0) return jsonError(`Data inbound untuk no_dokumen ${noDokumen}${kodeBarang ? ` dan kode_barang ${kodeBarang}` : ''} tidak ditemukan.`, 404);
      if (matches.length > 1 && !kodeBarang) return jsonError('Ditemukan lebih dari satu baris inbound untuk no_dokumen ini. Sertakan kode_barang atau id.', 409);
      targetId = Number(matches[0].id);
    }

    const existing = await db
      .select({ id: inboundLog.id, noDokumen: inboundLog.noDokumen, kodeBarang: inboundLog.kodeBarang, qtyLolosQc: inboundLog.qtyLolosQc, qtyReject: inboundLog.qtyReject, statusQc: inboundLog.statusQc, catatan: inboundLog.catatan })
      .from(inboundLog)
      .where(eq(inboundLog.id, targetId))
      .limit(1);

    if (existing.length === 0) return jsonError(`Data inbound dengan id ${targetId} tidak ditemukan.`, 404);
    const row = existing[0];

    const patch: Record<string, unknown> = {};
    if (qtyLolosQc !== null) patch.qtyLolosQc = normalizeNumber(qtyLolosQc, 0);
    if (qtyReject !== null) patch.qtyReject = normalizeNumber(qtyReject, 0);
    if (statusQcRaw) patch.statusQc = statusQcRaw;
    if (catatan !== undefined) patch.catatan = catatan;
    if (Object.keys(patch).length === 0) {
      return jsonError('Tidak ada field yang diperbarui. Kirim qty_lolos_qc, qty_reject, status_qc, atau catatan.', 400);
    }

    const updatedRows = await db
      .update(inboundLog)
      .set(patch)
      .where(eq(inboundLog.id, targetId))
      .returning({ id: inboundLog.id, noDokumen: inboundLog.noDokumen, kodeBarang: inboundLog.kodeBarang, qtyLolosQc: inboundLog.qtyLolosQc, qtyReject: inboundLog.qtyReject, statusQc: inboundLog.statusQc, catatan: inboundLog.catatan });

    const updated = updatedRows[0];
    return NextResponse.json({
      ok: true,
      entity,
      updated: {
        id: Number(updated?.id ?? row.id),
        no_dokumen: updated?.noDokumen ?? row.noDokumen,
        kode_barang: updated?.kodeBarang ?? row.kodeBarang,
        qty_lolos_qc: Number(updated?.qtyLolosQc ?? 0),
        qty_reject: Number(updated?.qtyReject ?? 0),
        status_qc: updated?.statusQc ?? row.statusQc,
        catatan: updated?.catatan ?? null,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[webhooks/appsheet/putaway] POST failed:', error);
    return NextResponse.json(
      {
        ok: false,
        error: 'Gagal memproses webhook putaway.',
        detail: process.env.NODE_ENV === 'production' ? undefined : message,
      },
      { status: 500 }
    );
  }
}
