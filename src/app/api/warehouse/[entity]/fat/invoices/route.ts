import { and, asc, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatInvoiceItems, fatInvoices, fatJournalEntries, outboundLog, pengajuanOrder, pengajuanOrderItems } from '@/db/schema/warehouse';
import { createInvoiceAutoJournal } from '@/lib/fat-auto-journal';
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
function isViewerRole(role: unknown) {
  return String(role ?? '').trim().toUpperCase() === 'VIEWER';
}

async function generateInvoiceNo(db: any, entity: string, type: string, period: string): Promise<string> {
  const prefix = `INV/${type}/${entity}/${period}/`;
  const countRows = await db.select({ total: sql<number>`count(*)::int` }).from(fatInvoices).where(ilike(fatInvoices.invoiceNo, `${prefix}%`));
  const seq = toNum(countRows[0]?.total) + 1;
  for (let i = 0; i < 30; i++) {
    const candidate = `${prefix}${String(seq + i).padStart(3, '0')}`;
    const exists = await db.select({ id: fatInvoices.id }).from(fatInvoices).where(eq(fatInvoices.invoiceNo, candidate)).limit(1);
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
    const type = (url.searchParams.get('type') || '').trim().toUpperCase();
    const status = (url.searchParams.get('status') || '').trim().toUpperCase();
    const month = (url.searchParams.get('month') || '').trim();
    const from = (url.searchParams.get('from') || '').trim();
    const to = (url.searchParams.get('to') || '').trim();
    const q = (url.searchParams.get('q') || '').trim();
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 100)));

    const conditions = [] as any[];
    if (type === 'AR' || type === 'AP') conditions.push(eq(fatInvoices.type, type));
    if (status && status !== 'ALL') conditions.push(eq(fatInvoices.status, status));
    if (isIsoDateString(from)) conditions.push(gte(fatInvoices.date, from));
    if (isIsoDateString(to)) conditions.push(lte(fatInvoices.date, to));
    if (!from && !to && /^\d{4}-\d{2}$/.test(month)) {
      conditions.push(gte(fatInvoices.date, `${month}-01`));
      conditions.push(lte(fatInvoices.date, `${month}-31`));
    }
    if (q) {
      const like = `%${q}%`;
      conditions.push(or(ilike(fatInvoices.invoiceNo, like), ilike(fatInvoices.partnerName, like), ilike(fatInvoices.refDoOrPo, like)));
    }

    const entries = await db
      .select({
        id: fatInvoices.id,
        type: fatInvoices.type,
        invoiceNo: fatInvoices.invoiceNo,
        date: fatInvoices.date,
        dueDate: fatInvoices.dueDate,
        partnerName: fatInvoices.partnerName,
        refDoOrPo: fatInvoices.refDoOrPo,
        subtotal: fatInvoices.subtotal,
        taxRate: fatInvoices.taxRate,
        taxAmount: fatInvoices.taxAmount,
        totalAmount: fatInvoices.totalAmount,
        paidAmount: fatInvoices.paidAmount,
        status: fatInvoices.status,
        journalId: fatInvoices.journalId,
        journalNo: fatJournalEntries.journalNo,
        notes: fatInvoices.notes,
        createdBy: fatInvoices.createdBy,
        createdAt: fatInvoices.createdAt,
      })
      .from(fatInvoices)
      .leftJoin(fatJournalEntries, eq(fatInvoices.journalId, fatJournalEntries.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(fatInvoices.date), desc(fatInvoices.id))
      .limit(limit);

    const ids = entries.map((e) => e.id);
    const items = ids.length
      ? await db.select().from(fatInvoiceItems).where(inArray(fatInvoiceItems.invoiceId, ids)).orderBy(asc(fatInvoiceItems.id))
      : [];
    const itemsByInvoice = new Map<number, any[]>();
    for (const it of items) {
      const arr = itemsByInvoice.get(it.invoiceId) ?? [];
      arr.push({ ...it, qty: toNum(it.qty), unitPrice: toNum(it.unitPrice), subtotal: toNum(it.subtotal) });
      itemsByInvoice.set(it.invoiceId, arr);
    }

    return NextResponse.json({
      ok: true,
      entity,
      rows: entries.map((e) => ({
        ...e,
        subtotal: toNum(e.subtotal),
        taxRate: toNum(e.taxRate),
        taxAmount: toNum(e.taxAmount),
        totalAmount: toNum(e.totalAmount),
        paidAmount: toNum(e.paidAmount),
        items: itemsByInvoice.get(e.id) ?? [],
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal memuat faktur.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);
    if (isViewerRole(session.role)) return jsonError('Akses ditolak. VIEWER tidak dapat membuat faktur.', 403);

    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const type = String(body.type ?? '').trim().toUpperCase();
    if (type !== 'AR' && type !== 'AP') return jsonError('type harus AR atau AP.');
    const date = normalizeDateToWitaIso(body.date) || getTodayWitaIso();
    const dueDate = normalizeDateToWitaIso(body.dueDate) || null;
    const partnerName = String(body.partnerName ?? '').trim() || null;
    const refDoOrPo = String(body.refDoOrPo ?? '').trim() || null;
    const taxRate = round2(Math.max(0, Math.min(100, normalizeNumber(body.taxRate, 0))));
    const notes = String(body.notes ?? '').trim() || null;
    const createdBy = session.namaLengkap || session.username;

    let rawItems: Array<Record<string, unknown>> = Array.isArray(body.items) ? (body.items as Array<Record<string, unknown>>) : [];
    if (rawItems.length === 0 && refDoOrPo) {
      // Tarik otomatis dari sumber (AR: No DO Outbound, AP: PO Procurement).
      if (type === 'AR') {
        const lines = await db.select({ kodeBarang: outboundLog.kodeBarang, namaBarang: outboundLog.namaBarang, qty: outboundLog.qty }).from(outboundLog).where(eq(outboundLog.noDo, refDoOrPo));
        rawItems = lines.map((l) => ({ kodeBarang: l.kodeBarang, namaBarang: l.namaBarang, qty: l.qty, unitPrice: 0 }));
      } else {
        const poRows = await db.select({ id: pengajuanOrder.id }).from(pengajuanOrder).where(eq(pengajuanOrder.noPoSupplier, refDoOrPo)).limit(1);
        if (poRows[0]) {
          const lines = await db.select({ kodeBarang: pengajuanOrderItems.kodeBarang, namaBarang: pengajuanOrderItems.namaBarang, qty: pengajuanOrderItems.qtyOrder, unitPrice: pengajuanOrderItems.hargaSatuan }).from(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, poRows[0].id));
          rawItems = lines.map((l) => ({ kodeBarang: l.kodeBarang, namaBarang: l.namaBarang, qty: l.qty, unitPrice: l.unitPrice }));
        }
      }
    }
    if (rawItems.length === 0) return jsonError('Minimal 1 item faktur.');

    const items: Array<{ kodeBarang: string | null; namaBarang: string | null; qty: number; unitPrice: number; subtotal: number }> = [];
    for (let i = 0; i < rawItems.length; i++) {
      const it = rawItems[i] ?? {};
      const qty = round2(Math.max(0, normalizeNumber(it.qty, NaN)));
      const unitPrice = round2(Math.max(0, normalizeNumber(it.unitPrice, 0)));
      if (!Number.isFinite(qty) || qty <= 0) return jsonError(`Item #${i + 1}: qty harus lebih dari 0.`);
      const kodeBarang = String(it.kodeBarang ?? '').trim() || null;
      const namaBarang = String(it.namaBarang ?? '').trim() || null;
      items.push({ kodeBarang, namaBarang, qty, unitPrice, subtotal: round2(qty * unitPrice) });
    }

    const subtotal = round2(items.reduce((a, it) => a + it.subtotal, 0));
    const taxAmount = round2((subtotal * taxRate) / 100);
    const totalAmount = round2(subtotal + taxAmount);

    if (refDoOrPo) {
      const dup = await db.select({ id: fatInvoices.id }).from(fatInvoices).where(and(eq(fatInvoices.type, type), eq(fatInvoices.refDoOrPo, refDoOrPo), sql`upper(trim(${fatInvoices.status})) <> 'VOID'`)).limit(1);
      if (dup[0]) return jsonError(`Faktur untuk referensi ${refDoOrPo} sudah ada (#${dup[0].id}).`, 409);
    }

    const period = date.slice(0, 7);
    const invoiceNo = String(body.invoiceNo ?? '').trim() || await generateInvoiceNo(db, entity, type, period);
    const dupNo = await db.select({ id: fatInvoices.id }).from(fatInvoices).where(eq(fatInvoices.invoiceNo, invoiceNo)).limit(1);
    if (dupNo[0]) return jsonError(`Nomor faktur ${invoiceNo} sudah ada.`, 409);

    const inserted = await db.insert(fatInvoices).values({
      type,
      invoiceNo,
      date,
      dueDate,
      partnerName,
      refDoOrPo,
      subtotal: String(subtotal),
      taxRate: String(taxRate),
      taxAmount: String(taxAmount),
      totalAmount: String(totalAmount),
      paidAmount: '0',
      status: 'UNPAID',
      notes,
      createdBy,
    }).returning();
    const invoice = inserted[0];
    if (!invoice) return jsonError('Gagal membuat faktur.', 500);

    const insertedItems: any[] = [];
    try {
      for (const it of items) {
        const res = await db.insert(fatInvoiceItems).values({
          invoiceId: invoice.id,
          kodeBarang: it.kodeBarang,
          namaBarang: it.namaBarang,
          qty: String(it.qty),
          unitPrice: String(it.unitPrice),
          subtotal: String(it.subtotal),
        }).returning();
        if (res[0]) insertedItems.push(res[0]);
      }
    } catch (lineError) {
      try { await db.delete(fatInvoiceItems).where(eq(fatInvoiceItems.invoiceId, invoice.id)); } catch { /* best effort */ }
      try { await db.delete(fatInvoices).where(eq(fatInvoices.id, invoice.id)); } catch { /* best effort */ }
      throw lineError;
    }

    let autoJournal: { journalId: number | null; reason?: string } = { journalId: null };
    try {
      autoJournal = await createInvoiceAutoJournal(db, {
        entity,
        invoice: { id: invoice.id, type, invoiceNo, date, subtotal, taxAmount, totalAmount },
        items: items.map((it) => ({ kodeBarang: it.kodeBarang, qty: it.qty })),
        createdBy,
      });
    } catch (journalError) {
      console.error('[fat/invoices] auto journal failed:', journalError);
    }
    const journalId = autoJournal.journalId;
    if (journalId) {
      await db.update(fatInvoices).set({ journalId }).where(eq(fatInvoices.id, invoice.id));
    } else if (autoJournal.reason) {
      console.warn('[fat/invoices] auto journal skipped:', autoJournal.reason);
    }

    return NextResponse.json({
      ok: true,
      entity,
      row: {
        ...invoice,
        journalId,
        subtotal,
        taxRate,
        taxAmount,
        totalAmount,
        paidAmount: 0,
        items: insertedItems.map((it) => ({ ...it, qty: toNum(it.qty), unitPrice: toNum(it.unitPrice), subtotal: toNum(it.subtotal) })),
      },
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal menyimpan faktur.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
