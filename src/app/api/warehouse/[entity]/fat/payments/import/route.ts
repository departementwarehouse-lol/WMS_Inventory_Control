import { eq, ilike, inArray, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatAccounts, fatInvoices, fatPayments } from '@/db/schema/warehouse';
import { createPaymentAutoJournal } from '@/lib/fat-auto-journal';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso } from '@/lib/warehouse';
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

export async function POST(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const body = await request.json().catch(() => null) as { rows?: Array<Record<string, unknown>> } | null;
    const rows = Array.isArray(body?.rows) ? body!.rows : null;
    if (!rows) return jsonError('Body JSON tidak valid. Harus berisi { rows: [...] }.');
    if (rows.length === 0) return jsonError('Tidak ada baris untuk diimport.');
    if (rows.length > 1000) return jsonError('Maksimal 1000 baris per import.');

    const invoiceNos = Array.from(new Set(rows.map((r) => String(r.invoice_no ?? '').trim()).filter(Boolean)));
    const accountCodes = Array.from(new Set(rows.map((r) => String(r.kode_akun_kas ?? '').trim()).filter(Boolean)));
    const [invoiceRows, accountRows] = await Promise.all([
      invoiceNos.length ? db.select().from(fatInvoices).where(inArray(fatInvoices.invoiceNo, invoiceNos)) : [],
      accountCodes.length ? db.select({ id: fatAccounts.id, code: fatAccounts.code }).from(fatAccounts).where(inArray(fatAccounts.code, accountCodes)) : [],
    ]);
    const invoiceByNo = new Map(invoiceRows.map((inv) => [inv.invoiceNo, inv]));
    const accountByCode = new Map(accountRows.map((a) => [a.code, a.id]));
    const paidMap = new Map<number, number>();
    const createdBy = session.namaLengkap || session.username;

    let success = 0;
    const errors: Array<{ row: number; invoiceNo?: string; error: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      const invoiceNo = String(r.invoice_no ?? '').trim();
      const amount = round2(normalizeNumber(r.amount, NaN));
      const method = String(r.method ?? 'CASH').trim().toUpperCase();
      const date = normalizeDateToWitaIso(r.date) || getTodayWitaIso();
      const notes = String(r.notes ?? '').trim() || null;
      const kodeAkunKas = String(r.kode_akun_kas ?? '').trim();

      if (!invoiceNo) { errors.push({ row: i + 2, error: 'invoice_no wajib diisi.' }); continue; }
      const invoice = invoiceByNo.get(invoiceNo);
      if (!invoice) { errors.push({ row: i + 2, invoiceNo, error: `Faktur ${invoiceNo} tidak ditemukan.` }); continue; }
      if (!Number.isFinite(amount) || amount <= 0) { errors.push({ row: i + 2, invoiceNo, error: 'amount harus lebih dari 0.' }); continue; }
      if (!['CASH', 'TRANSFER', 'GIRO'].includes(method)) { errors.push({ row: i + 2, invoiceNo, error: 'method harus CASH, TRANSFER, atau GIRO.' }); continue; }
      if (String(invoice.status).toUpperCase() === 'VOID') { errors.push({ row: i + 2, invoiceNo, error: 'Faktur VOID tidak dapat dibayar.' }); continue; }
      let cashAccountId: number | null = null;
      if (kodeAkunKas) {
        const accId = accountByCode.get(kodeAkunKas);
        if (!accId) { errors.push({ row: i + 2, invoiceNo, error: `Akun kas ${kodeAkunKas} tidak ditemukan.` }); continue; }
        cashAccountId = accId;
      }

      const total = toNum(invoice.totalAmount);
      const currentPaid = paidMap.get(invoice.id) ?? toNum(invoice.paidAmount);
      const sisa = round2(total - currentPaid);
      if (amount > sisa + 0.005) { errors.push({ row: i + 2, invoiceNo, error: `Nominal melebihi sisa tagihan (sisa ${sisa}).` }); continue; }
      const newPaid = round2(currentPaid + amount);
      const newStatus = newPaid >= total - 0.005 ? 'PAID' : newPaid > 0 ? 'PARTIAL' : 'UNPAID';

      try {
        const paymentNo = await generatePaymentNo(db, entity, date.slice(0, 7));
        const inserted = await db.insert(fatPayments).values({
          invoiceId: invoice.id,
          paymentNo,
          date,
          method,
          cashAccountId,
          amount: String(amount),
          notes,
          createdBy,
        }).returning();
        const payment = inserted[0];
        if (!payment) throw new Error('gagal menyimpan pembayaran.');
        try {
          await db.update(fatInvoices).set({ paidAmount: String(newPaid), status: newStatus }).where(eq(fatInvoices.id, invoice.id));
        } catch (updateError) {
          try { await db.delete(fatPayments).where(eq(fatPayments.id, payment.id)); } catch { /* best effort */ }
          throw updateError;
        }
        try {
          const auto = await createPaymentAutoJournal(db, {
            entity,
            invoice: { id: invoice.id, type: invoice.type, invoiceNo: invoice.invoiceNo },
            payment: { id: payment.id, amount, date, cashAccountId },
            createdBy,
          });
          if (auto.journalId) await db.update(fatPayments).set({ journalId: auto.journalId }).where(eq(fatPayments.id, payment.id));
        } catch (journalError) {
          console.error('[fat/payments/import] auto journal failed:', journalError);
        }
        paidMap.set(invoice.id, newPaid);
        invoice.paidAmount = String(newPaid);
        invoice.status = newStatus;
        success += 1;
      } catch (rowError) {
        errors.push({ row: i + 2, invoiceNo, error: rowError instanceof Error ? rowError.message : 'Gagal menyimpan baris.' });
      }
    }

    return NextResponse.json({ ok: true, entity, summary: { success, failed: errors.length }, errors });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal import pelunasan.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
