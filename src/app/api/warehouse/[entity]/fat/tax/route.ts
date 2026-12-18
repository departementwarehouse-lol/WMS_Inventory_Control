import { and, asc, desc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatInvoices, fatTaxRecords } from '@/db/schema/warehouse';
import { getTodayWitaIso, isIsoDateString } from '@/lib/warehouse';
import { canAccessFat } from '@/lib/fat-access';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

const TAX_TYPES = ['PPN_KELUARAN', 'PPN_MASUKAN', 'PPH_21', 'PPH_23', 'PPH_4_2'];

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}
function normalizeTaxType(v: unknown): string | null {
  const s = String(v ?? '').trim().toUpperCase().replace(/\s+/g, '_');
  return TAX_TYPES.includes(s) ? s : null;
}

export async function GET(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const url = new URL(request.url);
    const taxType = normalizeTaxType(url.searchParams.get('taxType'));
    const status = (url.searchParams.get('status') || '').trim().toUpperCase();
    const month = (url.searchParams.get('month') || '').trim();
    const from = (url.searchParams.get('from') || '').trim();
    const to = (url.searchParams.get('to') || '').trim();
    const q = (url.searchParams.get('q') || '').trim();
    const limit = Math.min(300, Math.max(1, Number(url.searchParams.get('limit') || 150)));

    const conditions = [] as any[];
    if (taxType) conditions.push(eq(fatTaxRecords.taxType, taxType));
    if (status && status !== 'ALL') conditions.push(eq(fatTaxRecords.status, status));
    if (isIsoDateString(from)) conditions.push(gte(fatTaxRecords.taxDate, from));
    if (isIsoDateString(to)) conditions.push(lte(fatTaxRecords.taxDate, to));
    if (!from && !to && /^\d{4}-\d{2}$/.test(month)) {
      conditions.push(gte(fatTaxRecords.taxDate, `${month}-01`));
      conditions.push(lte(fatTaxRecords.taxDate, `${month}-31`));
    }
    if (q) {
      const like = `%${q}%`;
      conditions.push(or(ilike(fatTaxRecords.nsfp, like), ilike(fatTaxRecords.notes, like), ilike(fatInvoices.invoiceNo, like), ilike(fatInvoices.partnerName, like)));
    }

    const rows = await db
      .select({
        id: fatTaxRecords.id,
        invoiceId: fatTaxRecords.invoiceId,
        taxType: fatTaxRecords.taxType,
        nsfp: fatTaxRecords.nsfp,
        taxDate: fatTaxRecords.taxDate,
        dppAmount: fatTaxRecords.dppAmount,
        taxRate: fatTaxRecords.taxRate,
        taxAmount: fatTaxRecords.taxAmount,
        status: fatTaxRecords.status,
        notes: fatTaxRecords.notes,
        createdBy: fatTaxRecords.createdBy,
        createdAt: fatTaxRecords.createdAt,
        invoiceNo: fatInvoices.invoiceNo,
        invoiceType: fatInvoices.type,
        partnerName: fatInvoices.partnerName,
        invoiceDate: fatInvoices.date,
      })
      .from(fatTaxRecords)
      .innerJoin(fatInvoices, eq(fatTaxRecords.invoiceId, fatInvoices.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(fatTaxRecords.taxDate), desc(fatTaxRecords.id))
      .limit(limit);

    return NextResponse.json({
      ok: true,
      entity,
      rows: rows.map((r) => ({ ...r, dppAmount: toNum(r.dppAmount), taxRate: toNum(r.taxRate), taxAmount: toNum(r.taxAmount) })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal memuat data pajak.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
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
    if (!Number.isFinite(invoiceId) || invoiceId <= 0) return jsonError('invoiceId tidak valid.');

    const invoiceRows = await db.select().from(fatInvoices).where(eq(fatInvoices.id, invoiceId)).limit(1);
    const invoice = invoiceRows[0];
    if (!invoice) return jsonError('Faktur tidak ditemukan.', 404);
    if (String(invoice.status).toUpperCase() === 'VOID') return jsonError('Faktur VOID tidak dapat dicatat pajaknya.', 409);

    const taxType = normalizeTaxType(body.taxType) ?? (String(invoice.type).toUpperCase() === 'AR' ? 'PPN_KELUARAN' : 'PPN_MASUKAN');
    const isPpn = taxType === 'PPN_KELUARAN' || taxType === 'PPN_MASUKAN';
    const nsfp = String(body.nsfp ?? '').trim() || null;
    const taxDate = isIsoDateString(String(body.taxDate ?? '')) ? String(body.taxDate) : getTodayWitaIso();
    const dppAmount = round2(Math.max(0, body.dppAmount === undefined ? toNum(invoice.subtotal) : toNum(body.dppAmount)));
    const taxRate = round2(Math.max(0, body.taxRate === undefined ? (isPpn ? toNum(invoice.taxRate) : 0) : toNum(body.taxRate)));
    const taxAmount = round2(Math.max(0, body.taxAmount === undefined ? (isPpn ? toNum(invoice.taxAmount) : (dppAmount * taxRate) / 100) : toNum(body.taxAmount)));
    const notes = String(body.notes ?? '').trim() || null;
    const createdBy = session.namaLengkap || session.username;

    const existingRows = await db
      .select()
      .from(fatTaxRecords)
      .where(and(eq(fatTaxRecords.invoiceId, invoiceId), eq(fatTaxRecords.taxType, taxType), sql`upper(trim(${fatTaxRecords.status})) <> 'VOID'`))
      .limit(1);

    if (existingRows[0]) {
      const updated = await db
        .update(fatTaxRecords)
        .set({ nsfp: nsfp ?? existingRows[0].nsfp, taxDate, dppAmount: String(dppAmount), taxRate: String(taxRate), taxAmount: String(taxAmount), notes: notes ?? existingRows[0].notes })
        .where(eq(fatTaxRecords.id, existingRows[0].id))
        .returning();
      return NextResponse.json({ ok: true, entity, row: updated[0] ?? null, updated: true });
    }

    const inserted = await db.insert(fatTaxRecords).values({
      invoiceId,
      taxType,
      nsfp,
      taxDate,
      dppAmount: String(dppAmount),
      taxRate: String(taxRate),
      taxAmount: String(taxAmount),
      status: 'DRAFT',
      notes,
      createdBy,
    }).returning();

    return NextResponse.json({ ok: true, entity, row: inserted[0] ?? null }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal menyimpan data pajak.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
