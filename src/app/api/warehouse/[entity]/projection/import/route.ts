import { sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { masterBarang, stockProjection } from '@/db/schema/warehouse';
import { normalizeNumber } from '@/lib/normalize';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function isViewer(role: unknown): boolean {
  return String(role ?? '').trim().toUpperCase() === 'VIEWER';
}

type ProjectionImportValue = {
  periode: string;
  kodeBarang: string;
  qtyProyeksi: string;
  catatan: string | null;
  updatedBy: string;
};

export async function POST(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (isViewer(session.role)) {
      return jsonError('Akses ditolak. VIEWER tidak dapat import proyeksi stock.', 403);
    }

    const body = (await request.json().catch(() => null)) as { rows?: Array<Record<string, unknown>> } | null;
    const rawRows = Array.isArray(body?.rows) ? body!.rows : null;
    if (!rawRows) return jsonError('Body JSON tidak valid. Harus berisi { rows: [...] }.');
    if (rawRows.length === 0) return jsonError('Tidak ada baris untuk diimport.');
    if (rawRows.length > 1000) return jsonError('Maksimal 1000 baris per import.');

    const masterRows = await db.select({ kodeBarang: masterBarang.kodeBarang }).from(masterBarang);
    const validCodes = new Set(masterRows.map((m: any) => String(m.kodeBarang)));
    const updatedBy = session.namaLengkap || session.username;

    const errors: Array<{ row: number; kodeBarang?: string; error: string }> = [];
    const entries = new Map<string, ProjectionImportValue>();

    rawRows.forEach((raw, i) => {
      const rowNo = i + 2;
      const r = (raw ?? {}) as Record<string, unknown>;
      const kodeBarang = String(r.kode_barang ?? '').trim();
      const periode = String(r.periode ?? '').trim();
      const qtyProyeksi = normalizeNumber(r.qty_proyeksi, NaN);
      const catatan = String(r.catatan ?? '').trim();

      if (!kodeBarang) {
        errors.push({ row: rowNo, error: 'kode_barang wajib diisi.' });
        return;
      }
      if (!validCodes.has(kodeBarang)) {
        errors.push({ row: rowNo, kodeBarang, error: `SKU ${kodeBarang} tidak ditemukan di master barang.` });
        return;
      }
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(periode)) {
        errors.push({ row: rowNo, kodeBarang, error: 'periode harus berformat YYYY-MM.' });
        return;
      }
      if (!Number.isFinite(qtyProyeksi) || qtyProyeksi < 0) {
        errors.push({ row: rowNo, kodeBarang, error: 'qty_proyeksi harus berupa angka >= 0.' });
        return;
      }

      const key = `${periode}|${kodeBarang}`;
      entries.set(key, {
        periode,
        kodeBarang,
        qtyProyeksi: String(Math.round((qtyProyeksi + Number.EPSILON) * 1000) / 1000),
        catatan: catatan || null,
        updatedBy,
      });
    });

    const values = Array.from(entries.values());
    const CHUNK_SIZE = 100;
    for (let i = 0; i < values.length; i += CHUNK_SIZE) {
      const chunk = values.slice(i, i + CHUNK_SIZE);
      await db
        .insert(stockProjection)
        .values(chunk)
        .onConflictDoUpdate({
          target: [stockProjection.periode, stockProjection.kodeBarang],
          set: {
            qtyProyeksi: sql`excluded.qty_proyeksi`,
            catatan: sql`excluded.catatan`,
            updatedBy: sql`excluded.updated_by`,
            updatedAt: sql`now()`,
          },
        });
    }

    return NextResponse.json({
      ok: true,
      entity,
      summary: { success: values.length, failed: errors.length },
      errors,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[projection/import] POST failed:', error);
    return NextResponse.json(
      {
        ok: false,
        error: 'Gagal import proyeksi stock.',
        detail: process.env.NODE_ENV === 'production' ? undefined : message,
      },
      { status: 500 }
    );
  }
}
