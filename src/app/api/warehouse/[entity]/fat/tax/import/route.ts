import { and, eq, inArray, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatInvoices, fatTaxRecords } from '@/db/schema/warehouse';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso } from '@/lib/warehouse';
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
    const invoiceRows = invoiceNos.length ? await db.select().from(fatInvoices).where(inArray(fatInvoices.invoiceNo, invoiceNos)) : [];
    const invoiceByNo = new Map(invoiceRows.map((inv) => [inv.invoiceNo, inv]));
    const createdBy = session.namaLengkap || session.username;

    let success = 0;
    let updated = 0;
    const errors: Array<{ row: number; invoiceNo?: string; error: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      const invoiceNo = String(r.invoice_no ?? '').trim();
      const invoice = invoiceByNo.get(invoiceNo);
      if (!invoice) { errors.push({ row: i + 2, invoiceNo, error: `Faktur ${invoiceNo} tidak ditemukan.` }); continue; }

      const taxType = normalizeTaxType(r.tax_type);
      if (!taxType) { errors.push({ row: i + 2, invoiceNo, error: 'tax_type tidak valid.' }); continue; }
      const isPpn = taxType === 'PPN_KELUARAN' || taxType === 'PPN_MASUKAN';
      const status = String(r.status ?? 'DRAFT').trim().toUpperCase() || 'DRAFT';
      if (!['DRAFT', 'REPORTED', 'VOID'].includes(status)) { errors.push({ row: i + 2, invoiceNo, error: 'status harus DRAFT, REPORTED, atau VOID.' }); continue; }

      const nsfp = String(r.nsfp ?? '').trim() || null;
      const taxDate = normalizeDateToWitaIso(r.tax_date) || getTodayWitaIso();
      const dppAmount = round2(Math.max(0, r.dpp_amount === undefined || r.dpp_amount === '' ? toNum(invoice.subtotal) : normalizeNumber(r.dpp_amount, 0)));
      const taxRate = round2(Math.max(0, r.tax_rate === undefined || r.tax_rate === '' ? (isPpn ? toNum(invoice.taxRate) : 0) : normalizeNumber(r.tax_rate, 0)));
      const taxAmount = round2(Math.max(0, r.tax_amount === undefined || r.tax_amount === '' ? (isPpn ? toNum(invoice.taxAmount) : (dppAmount * taxRate) / 100) : normalizeNumber(r.tax_amount, 0)));
      const notes = String(r.notes ?? '').trim() || null;

      try {
        const existingRows = await db.select().from(fatTaxRecords)
          .where(and(eq(fatTaxRecords.invoiceId, invoice.id), eq(fatTaxRecords.taxType, taxType), sql`upper(trim(${fatTaxRecords.status})) <> 'VOID'`))
          .limit(1);
        if (existingRows[0]) {
          await db.update(fatTaxRecords).set({
            nsfp: nsfp ?? existingRows[0].nsfp,
            taxDate,
            dppAmount: String(dppAmount),
            taxRate: String(taxRate),
            taxAmount: String(taxAmount),
            status,
            notes: notes ?? existingRows[0].notes,
          }).where(eq(fatTaxRecords.id, existingRows[0].id));
          updated += 1;
        } else {
          await db.insert(fatTaxRecords).values({
            invoiceId: invoice.id,
            taxType,
            nsfp,
            taxDate,
            dppAmount: String(dppAmount),
            taxRate: String(taxRate),
            taxAmount: String(taxAmount),
            status,
            notes,
            createdBy,
          });
          success += 1;
        }
      } catch (rowError) {
        errors.push({ row: i + 2, invoiceNo, error: rowError instanceof Error ? rowError.message : 'Gagal menyimpan baris.' });
      }
    }

    return NextResponse.json({ ok: true, entity, summary: { created: success, updated, failed: errors.length }, errors });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal import pajak.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
