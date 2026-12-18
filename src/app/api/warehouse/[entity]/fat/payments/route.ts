import { and, desc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatAccounts, fatInvoices, fatPayments } from '@/db/schema/warehouse';
import { createPaymentAutoJournal } from '@/lib/fat-auto-journal';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso, isIsoDateString } from '@/lib/warehouse';
import { canAccessFat } from '@/lib/fat-access';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

async function generatePaymentNo(db: any, entity: string, period: string): Promise<string> {
  const prefix = `PAY/${entity}/${period}/`;
  const countRows = await db.select({ total: sql<number>`count(*)::int` }).from(fatPayments).where(ilike(fatPayments.paymentNo, `${prefix}%`));
  const seq = toNum(countRows[0]?.total) + 1;
  for (let i = 0; i < 30; i++) {
    const candidate = `${prefix}${String(seq + i).padStart(3, '0')}`;
    const exists = await db.select({ id: fatPayments.id }).from(fatPayments).where(eq(fatPayments.paymentNo, candidate)).limit(1);
    if (!exists[0]) return candidate;
  }
  return `${prefix}${Date.now() % 100000}`;
}

export async function GET(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const url = new URL(request.url);
    const invoiceId = Number(url.searchParams.get('invoiceId'));
    const from = (url.searchParams.get('from') || '').trim();
    const to = (url.searchParams.get('to') || '').trim();
    const q = (url.searchParams.get('q') || '').trim();
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 100)));

    const conditions = [] as any[];
    if (Number.isFinite(invoiceId) && invoiceId > 0) conditions.push(eq(fatPayments.invoiceId, invoiceId));
    if (isIsoDateString(from)) conditions.push(gte(fatPayments.date, from));
    if (isIsoDateString(to)) conditions.push(lte(fatPayments.date, to));
    if (q) {
      const like = `%${q}%`;
      conditions.push(or(ilike(fatPayments.paymentNo, like), ilike(fatPayments.notes, like), ilike(fatInvoices.invoiceNo, like), ilike(fatInvoices.partnerName, like)));
    }

    const rows = await db
      .select({
        id: fatPayments.id,
        invoiceId: fatPayments.invoiceId,
        paymentNo: fatPayments.paymentNo,
        date: fatPayments.date,
        method: fatPayments.method,
        cashAccountId: fatPayments.cashAccountId,
        amount: fatPayments.amount,
        notes: fatPayments.notes,
        journalId: fatPayments.journalId,
        createdBy: fatPayments.createdBy,
        createdAt: fatPayments.createdAt,
        invoiceNo: fatInvoices.invoiceNo,
        invoiceType: fatInvoices.type,
        partnerName: fatInvoices.partnerName,
      })
      .from(fatPayments)
      .innerJoin(fatInvoices, eq(fatPayments.invoiceId, fatInvoices.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(fatPayments.date), desc(fatPayments.id))
      .limit(limit);

    return NextResponse.json({ ok: true, entity, rows: rows.map((r) => ({ ...r, amount: toNum(r.amount) })) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal memuat pelunasan.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const invoiceId = Number(body.invoiceId);
    const amount = round2(normalizeNumber(body.amount, NaN));
    const method = String(body.method ?? 'CASH').trim().toUpperCase();
    const date = normalizeDateToWitaIso(body.date) || getTodayWitaIso();
    const notes = String(body.notes ?? '').trim() || null;
    const cashAccountIdRaw = Number(body.cashAccountId);
    const cashAccountId = Number.isFinite(cashAccountIdRaw) && cashAccountIdRaw > 0 ? cashAccountIdRaw : null;
    const createdBy = session.namaLengkap || session.username;

    if (!Number.isFinite(invoiceId) || invoiceId <= 0) return jsonError('invoiceId tidak valid.');
    if (!Number.isFinite(amount) || amount <= 0) return jsonError('amount harus lebih dari 0.');
    if (!['CASH', 'TRANSFER', 'GIRO'].includes(method)) return jsonError('method harus CASH, TRANSFER, atau GIRO.');

    const invoiceRows = await db.select().from(fatInvoices).where(eq(fatInvoices.id, invoiceId)).limit(1);
    const invoice = invoiceRows[0];
    if (!invoice) return jsonError('Faktur tidak ditemukan.', 404);
    if (String(invoice.status).toUpperCase() === 'VOID') return jsonError('Faktur VOID tidak dapat dibayar.', 409);

    if (cashAccountId) {
      const accRows = await db.select({ id: fatAccounts.id }).from(fatAccounts).where(eq(fatAccounts.id, cashAccountId)).limit(1);
      if (!accRows[0]) return jsonError('Akun kas/bank tidak ditemukan.', 404);
    }

    const total = toNum(invoice.totalAmount);
    const paid = toNum(invoice.paidAmount);
    const sisa = round2(total - paid);
    if (amount > sisa + 0.005) return jsonError(`Nominal melebihi sisa tagihan (sisa ${sisa}).`);
    const newPaid = round2(paid + amount);
    const newStatus = newPaid >= total - 0.005 ? 'PAID' : newPaid > 0 ? 'PARTIAL' : 'UNPAID';

    const period = date.slice(0, 7);
    const paymentNo = String(body.paymentNo ?? '').trim() || await generatePaymentNo(db, entity, period);
    const dupNo = await db.select({ id: fatPayments.id }).from(fatPayments).where(eq(fatPayments.paymentNo, paymentNo)).limit(1);
    if (dupNo[0]) return jsonError(`Nomor pembayaran ${paymentNo} sudah ada.`, 409);

    const inserted = await db.insert(fatPayments).values({
      invoiceId,
      paymentNo,
      date,
      method,
      cashAccountId,
      amount: String(amount),
      notes,
      createdBy,
    }).returning();
    const payment = inserted[0];
    if (!payment) return jsonError('Gagal menyimpan pembayaran.', 500);

    try {
      await db.update(fatInvoices).set({ paidAmount: String(newPaid), status: newStatus }).where(eq(fatInvoices.id, invoiceId));
    } catch (updateError) {
      try { await db.delete(fatPayments).where(eq(fatPayments.id, payment.id)); } catch { /* best effort */ }
      throw updateError;
    }

    let autoJournal: { journalId: number | null; reason?: string } = { journalId: null };
    try {
      autoJournal = await createPaymentAutoJournal(db, {
        entity,
        invoice: { id: invoice.id, type: invoice.type, invoiceNo: invoice.invoiceNo },
        payment: { id: payment.id, amount, date, cashAccountId },
        createdBy,
      });
    } catch (journalError) {
      console.error('[fat/payments] auto journal failed:', journalError);
    }
    if (autoJournal.journalId) {
      await db.update(fatPayments).set({ journalId: autoJournal.journalId }).where(eq(fatPayments.id, payment.id));
    } else if (autoJournal.reason) {
      console.warn('[fat/payments] auto journal skipped:', autoJournal.reason);
    }

    return NextResponse.json({
      ok: true,
      entity,
      row: { ...payment, amount: toNum(payment.amount), journalId: autoJournal.journalId ?? payment.journalId ?? null },
      invoice: { id: invoiceId, paidAmount: newPaid, status: newStatus },
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal menyimpan pelunasan.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
