import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatJournalEntries, fatJournalLines } from '@/db/schema/warehouse';
import { canAccessFat } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

export async function PATCH(request: Request, { params }: { params: Promise<{ entity: string; id: string }> }) {
  try {
    const { entity: entityParam, id: idParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const id = Number(idParam);
    if (!Number.isFinite(id)) return jsonError('id jurnal tidak valid.');

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');
    const action = String(body.action ?? '').trim().toUpperCase();
    if (action !== 'POST' && action !== 'VOID') return jsonError('action harus POST atau VOID.');

    const existingRows = await db.select().from(fatJournalEntries).where(eq(fatJournalEntries.id, id)).limit(1);
    const entry = existingRows[0];
    if (!entry) return jsonError('Jurnal tidak ditemukan.', 404);

    if (action === 'POST') {
      if (entry.status !== 'DRAFT') return jsonError(`Jurnal berstatus ${entry.status} tidak dapat diposting.`, 409);
      const lines = await db.select().from(fatJournalLines).where(eq(fatJournalLines.journalId, id));
      const totalDebit = round2(lines.reduce((a, l) => a + toNum(l.debit), 0));
      const totalCredit = round2(lines.reduce((a, l) => a + toNum(l.credit), 0));
      if (lines.length < 2 || totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 0.005) {
        return jsonError('Jurnal tidak seimbang atau kosong, tidak dapat diposting.');
      }
      const updated = await db.update(fatJournalEntries).set({ status: 'POSTED' }).where(eq(fatJournalEntries.id, id)).returning();
      return NextResponse.json({ ok: true, entity, row: updated[0] ?? null });
    }

    if (entry.status === 'VOID') return jsonError('Jurnal sudah VOID.', 409);
    const updated = await db.update(fatJournalEntries).set({ status: 'VOID' }).where(eq(fatJournalEntries.id, id)).returning();
    return NextResponse.json({ ok: true, entity, row: updated[0] ?? null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal memperbarui jurnal.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
