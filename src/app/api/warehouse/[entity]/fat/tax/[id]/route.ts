import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatTaxRecords } from '@/db/schema/warehouse';
import { canAccessFat } from '@/lib/fat-access';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

const ALLOWED_STATUS = ['DRAFT', 'REPORTED', 'VOID'];

export async function PATCH(request: Request, { params }: { params: Promise<{ entity: string; id: string }> }) {
  try {
    const { entity: entityParam, id: idParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const id = Number(idParam);
    if (!Number.isFinite(id)) return jsonError('id pajak tidak valid.');

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const updates: Record<string, unknown> = {};
    if (body.nsfp !== undefined) updates.nsfp = String(body.nsfp ?? '').trim() || null;
    if (body.taxDate !== undefined) updates.taxDate = String(body.taxDate ?? '').trim() || null;
    if (body.notes !== undefined) updates.notes = String(body.notes ?? '').trim() || null;
    if (body.status !== undefined) {
      const status = String(body.status ?? '').trim().toUpperCase();
      if (!ALLOWED_STATUS.includes(status)) return jsonError('status harus DRAFT, REPORTED, atau VOID.');
      updates.status = status;
    }
    if (Object.keys(updates).length === 0) return jsonError('Tidak ada perubahan.');

    const updated = await db.update(fatTaxRecords).set(updates).where(eq(fatTaxRecords.id, id)).returning();
    if (!updated[0]) return jsonError('Catatan pajak tidak ditemukan.', 404);
    return NextResponse.json({ ok: true, entity, row: updated[0] });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal memperbarui data pajak.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
