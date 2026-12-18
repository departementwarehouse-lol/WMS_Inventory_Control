import { and, eq, ilike, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatInvoiceItems, fatInvoices, fatJournalEntries } from '@/db/schema/warehouse';
import { createInvoiceAutoJournal } from '@/lib/fat-auto-journal';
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

export async function POST(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const body = await request.json().catch(() => null) as { rows?: Array<Record<string, unknown>>; type?: string } | null;
    const rows = Array.isArray(body?.rows) ? body!.rows : null;
    if (!rows) return jsonError('Body JSON tidak valid. Harus berisi { rows: [...] }.');
    if (rows.length === 0) return jsonError('Tidak ada baris untuk diimport.');
    if (rows.length > 1000) return jsonError('Maksimal 1000 baris per import.');

    const groups = new Map<string, Array<Record<string, unknown>>>();
    const errors: Array<{ group?: string; row?: number; error: string }> = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      const groupKey = String(r.group_key ?? '').trim();
      if (!groupKey) { errors.push({ row: i + 2, error: 'group_key wajib diisi.' }); continue; }
      const arr = groups.get(groupKey) ?? [];
      arr.push(r);
      groups.set(groupKey, arr);
    }

    const createdBy = session.namaLengkap || session.username;
    const seenRefs = new Set<string>();
    let invoices = 0;
    let itemCount = 0;
    let failedGroups = 0;

    for (const [groupKey, groupRows] of groups.entries()) {
      try {
        const first = groupRows[0] ?? {};
        const type = String(first.type ?? body?.type ?? '').trim().toUpperCase();
        if (type !== 'AR' && type !== 'AP') throw new Error('type harus AR atau AP.');
        const date = normalizeDateToWitaIso(first.date) || getTodayWitaIso();
        const dueDate = normalizeDateToWitaIso(first.due_date) || null;
        const partnerName = String(first.partner_name ?? '').trim() || null;
        const refDoOrPo = String(first.ref_do_or_po ?? '').trim() || null;
        const taxRate = round2(Math.max(0, Math.min(100, normalizeNumber(first.tax_rate, 0))));
        const notes = String(first.notes ?? '').trim() || null;

        const items: Array<{ kodeBarang: string | null; namaBarang: string | null; qty: number; unitPrice: number; subtotal: number }> = [];
        for (const r of groupRows) {
          const qty = round2(Math.max(0, normalizeNumber(r.qty, NaN)));
          const unitPrice = round2(Math.max(0, normalizeNumber(r.unit_price, 0)));
          if (!Number.isFinite(qty) || qty <= 0) throw new Error('qty harus lebih dari 0.');
          items.push({
            kodeBarang: String(r.kode_barang ?? '').trim() || null,
            namaBarang: String(r.nama_barang ?? '').trim() || null,
            qty,
            unitPrice,
            subtotal: round2(qty * unitPrice),
          });
        }
        if (items.length === 0) throw new Error('Minimal 1 item faktur.');

        if (refDoOrPo) {
          if (seenRefs.has(refDoOrPo)) throw new Error(`Referensi ${refDoOrPo} duplikat di file import.`);
          const dup = await db.select({ id: fatInvoices.id }).from(fatInvoices)
            .where(and(eq(fatInvoices.type, type), eq(fatInvoices.refDoOrPo, refDoOrPo), sql`upper(trim(${fatInvoices.status})) <> 'VOID'`))
            .limit(1);
          if (dup[0]) throw new Error(`Faktur untuk referensi ${refDoOrPo} sudah ada (#${dup[0].id}).`);
          seenRefs.add(refDoOrPo);
        }

        const subtotal = round2(items.reduce((a, it) => a + it.subtotal, 0));
        const taxAmount = round2((subtotal * taxRate) / 100);
        const totalAmount = round2(subtotal + taxAmount);
        const invoiceNo = await generateInvoiceNo(db, entity, type, date.slice(0, 7));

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
        if (!invoice) throw new Error('gagal membuat header faktur.');

        try {
          for (const it of items) {
            await db.insert(fatInvoiceItems).values({
              invoiceId: invoice.id,
              kodeBarang: it.kodeBarang,
              namaBarang: it.namaBarang,
              qty: String(it.qty),
              unitPrice: String(it.unitPrice),
              subtotal: String(it.subtotal),
            });
          }
        } catch (lineError) {
          try { await db.delete(fatInvoiceItems).where(eq(fatInvoiceItems.invoiceId, invoice.id)); } catch { /* best effort */ }
          try { await db.delete(fatInvoices).where(eq(fatInvoices.id, invoice.id)); } catch { /* best effort */ }
          throw lineError;
        }

        try {
          const auto = await createInvoiceAutoJournal(db, {
            entity,
            invoice: { id: invoice.id, type, invoiceNo, date, subtotal, taxAmount, totalAmount },
            items: items.map((it) => ({ kodeBarang: it.kodeBarang, qty: it.qty })),
            createdBy,
          });
          if (auto.journalId) await db.update(fatInvoices).set({ journalId: auto.journalId }).where(eq(fatInvoices.id, invoice.id));
        } catch (journalError) {
          console.error('[fat/invoices/import] auto journal failed:', journalError);
        }

        invoices += 1;
        itemCount += items.length;
      } catch (groupError) {
        failedGroups += 1;
        errors.push({ group: groupKey, error: groupError instanceof Error ? groupError.message : 'Gagal membuat faktur.' });
      }
    }

    return NextResponse.json({ ok: true, entity, summary: { invoices, items: itemCount, failedGroups }, errors });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal import faktur.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
