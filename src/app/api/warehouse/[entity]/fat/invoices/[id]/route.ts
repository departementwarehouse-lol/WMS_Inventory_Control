import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatInvoices, fatJournalEntries, fatPayments } from '@/db/schema/warehouse';
import { canAccessFat } from '@/lib/fat-access';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

export async function PATCH(request: Request, { params }: { params: Promise<{ entity: string; id: string }> }) {
  try {
    const { entity: entityParam, id: idParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const id = Number(idParam);
    if (!Number.isFinite(id)) return jsonError('id faktur tidak valid.');

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    const action = String(body?.action ?? 'VOID').trim().toUpperCase();
    if (action !== 'VOID') return jsonError('action harus VOID.');

    const rows = await db.select().from(fatInvoices).where(eq(fatInvoices.id, id)).limit(1);
    const invoice = rows[0];
    if (!invoice) return jsonError('Faktur tidak ditemukan.', 404);
    if (String(invoice.status).toUpperCase() === 'VOID') return jsonError('Faktur sudah VOID.', 409);

    const payments = await db.select({ id: fatPayments.id }).from(fatPayments).where(eq(fatPayments.invoiceId, id)).limit(1);
    if (payments[0]) return jsonError('Faktur sudah memiliki pembayaran aktif, tidak dapat di-VOID.', 409);

    const updated = await db.update(fatInvoices).set({ status: 'VOID' }).where(eq(fatInvoices.id, id)).returning();
    // Jurnal otomatis terkait ikut di-VOID agar Buku Besar tetap akurat.
    if (invoice.journalId) {
      await db.update(fatJournalEntries).set({ status: 'VOID' }).where(eq(fatJournalEntries.id, invoice.journalId));
    }
    return NextResponse.json({ ok: true, entity, row: updated[0] ?? null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal membatalkan faktur.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
