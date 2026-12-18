import { and, asc, eq, ilike, lte, sql } from 'drizzle-orm';

import { fatAccounts, fatJournalEntries, fatJournalLines, inboundLog, masterBarang, outboundLog } from '../db/schema/warehouse';
import { computeFifoLayers } from './fifo';

export type FatAccountRef = { id: number; code: string; name: string };
export type AutoJournalResult = { journalId: number | null; skipped?: boolean; reason?: string };

const INBOUND_ACCEPTED_SQL = sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'RECEIVED', 'PUTAWAY COMPLETED')`;
const OUTBOUND_DEDUCTED_SQL = sql`upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED', 'DELIVERED')`;

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

export async function findFatAccount(
  db: any,
  spec: { codes: string[]; names: string[]; category?: string }
): Promise<FatAccountRef | null> {
  for (const code of spec.codes) {
    const rows = await db.select({ id: fatAccounts.id, code: fatAccounts.code, name: fatAccounts.name }).from(fatAccounts).where(and(eq(fatAccounts.code, code), eq(fatAccounts.isActive, true))).limit(1);
    if (rows[0]) return rows[0];
  }
  for (const name of spec.names) {
    const rows = await db.select({ id: fatAccounts.id, code: fatAccounts.code, name: fatAccounts.name }).from(fatAccounts).where(and(eq(fatAccounts.isActive, true), ilike(fatAccounts.name, `%${name}%`))).limit(1);
    if (rows[0]) return rows[0];
  }
  if (spec.category) {
    const rows = await db.select({ id: fatAccounts.id, code: fatAccounts.code, name: fatAccounts.name }).from(fatAccounts).where(and(eq(fatAccounts.isActive, true), eq(fatAccounts.category, spec.category))).limit(1);
    if (rows[0]) return rows[0];
  }
  return null;
}

export async function createAutoJournal(
  db: any,
  params: {
    entity: string;
    date: string;
    description: string;
    sourceType: string;
    sourceId: string;
    createdBy?: string;
    lines: Array<{ accountId: number; debit: number; credit: number; memo?: string }>;
  }
): Promise<AutoJournalResult> {
  const lines = params.lines
    .map((l) => ({ ...l, debit: round2(Math.max(0, l.debit)), credit: round2(Math.max(0, l.credit)) }))
    .filter((l) => l.debit > 0 || l.credit > 0);
  const totalDebit = round2(lines.reduce((a, l) => a + l.debit, 0));
  const totalCredit = round2(lines.reduce((a, l) => a + l.credit, 0));
  if (lines.length < 2 || totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 0.005) {
    return { journalId: null, reason: `Jurnal otomatis tidak seimbang/kosong (D ${totalDebit} / K ${totalCredit}).` };
  }

  // Idempoten: sourceType + sourceId (jurnal VOID boleh dibuat ulang).
  const existing = await db
    .select({ id: fatJournalEntries.id })
    .from(fatJournalEntries)
    .where(and(eq(fatJournalEntries.sourceType, params.sourceType), eq(fatJournalEntries.sourceId, params.sourceId), sql`upper(trim(${fatJournalEntries.status})) <> 'VOID'`))
    .limit(1);
  if (existing[0]) return { journalId: existing[0].id, skipped: true };

  const period = params.date.slice(0, 7);
  const prefix = `AUTO/${params.entity}/${period}/`;
  const countRows = await db.select({ total: sql<number>`count(*)::int` }).from(fatJournalEntries).where(ilike(fatJournalEntries.journalNo, `${prefix}%`));
  const seq = toNum(countRows[0]?.total) + 1;
  let journalNo = `${prefix}${String(seq).padStart(3, '0')}`;
  for (let i = 0; i < 30; i++) {
    const candidate = `${prefix}${String(seq + i).padStart(3, '0')}`;
    const exists = await db.select({ id: fatJournalEntries.id }).from(fatJournalEntries).where(eq(fatJournalEntries.journalNo, candidate)).limit(1);
    if (!exists[0]) { journalNo = candidate; break; }
  }

  const inserted = await db.insert(fatJournalEntries).values({
    journalNo,
    date: params.date,
    period,
    description: params.description,
    sourceType: params.sourceType,
    sourceId: params.sourceId,
    status: 'POSTED',
    createdBy: params.createdBy ?? null,
  }).returning();
  const entry = inserted[0];
  if (!entry) return { journalId: null, reason: 'Gagal membuat header jurnal.' };

  try {
    for (const line of lines) {
      await db.insert(fatJournalLines).values({
        journalId: entry.id,
        accountId: line.accountId,
        debit: String(line.debit),
        credit: String(line.credit),
        memo: line.memo ?? null,
      });
    }
  } catch (lineError) {
    // Kompensasi manual (neon-http tanpa transaksi).
    try { await db.delete(fatJournalLines).where(eq(fatJournalLines.journalId, entry.id)); } catch { /* best effort */ }
    try { await db.delete(fatJournalEntries).where(eq(fatJournalEntries.id, entry.id)); } catch { /* best effort */ }
    throw lineError;
  }

  return { journalId: entry.id };
}

async function computeFifoHpp(db: any, items: Array<{ kodeBarang?: string | null; qty: number }>, date: string): Promise<number> {
  const bySku = new Map<string, number>();
  for (const it of items) {
    const kode = String(it.kodeBarang || '').trim();
    if (!kode || it.qty <= 0) continue;
    bySku.set(kode, (bySku.get(kode) || 0) + it.qty);
  }
  let total = 0;
  for (const [kode, qty] of bySku.entries()) {
    const [mbRows, inRows, outRows] = await Promise.all([
      db.select({ stokAwal: masterBarang.stokAwal, hppSatuan: masterBarang.hppSatuan }).from(masterBarang).where(eq(masterBarang.kodeBarang, kode)).limit(1),
      db.select({ id: inboundLog.id, tanggal: inboundLog.tanggal, noDokumen: inboundLog.noDokumen, qtyLolosQc: inboundLog.qtyLolosQc, hargaSatuan: inboundLog.hargaSatuan }).from(inboundLog).where(and(eq(inboundLog.kodeBarang, kode), INBOUND_ACCEPTED_SQL, lte(inboundLog.tanggal, date))).orderBy(asc(inboundLog.tanggal), asc(inboundLog.id)),
      db.select({ id: outboundLog.id, tanggal: outboundLog.tanggalOrder, qty: outboundLog.qty }).from(outboundLog).where(and(eq(outboundLog.kodeBarang, kode), OUTBOUND_DEDUCTED_SQL, lte(outboundLog.tanggalOrder, date))).orderBy(asc(outboundLog.tanggalOrder), asc(outboundLog.id)),
    ]);
    const fifo = computeFifoLayers({
      stokAwal: toNum(mbRows[0]?.stokAwal),
      fallbackHpp: toNum(mbRows[0]?.hppSatuan),
      inboundLots: inRows.map((r: any) => ({ id: r.id, tanggal: r.tanggal, noDokumen: r.noDokumen, qtyLolosQc: toNum(r.qtyLolosQc), hargaSatuan: toNum(r.hargaSatuan) })),
      outboundEvents: outRows.map((r: any) => ({ id: r.id, tanggal: r.tanggal, qty: toNum(r.qty) })),
    });
    total += qty * fifo.avgCostFifo;
  }
  return round2(total);
}

export async function createInvoiceAutoJournal(
  db: any,
  opts: {
    entity: string;
    invoice: { id: number; type: string; invoiceNo: string; date: string; subtotal: number; taxAmount: number; totalAmount: number };
    items: Array<{ kodeBarang?: string | null; qty: number }>;
    createdBy?: string;
  }
): Promise<AutoJournalResult> {
  const isAr = String(opts.invoice.type).toUpperCase() === 'AR';
  const sourceType = isAr ? 'INVOICE_AR' : 'INVOICE_AP';
  const description = `Faktur ${isAr ? 'Penjualan' : 'Pembelian'} ${opts.invoice.invoiceNo}`;

  if (isAr) {
    const [piutang, penjualan, ppnKeluaran, hpp, persediaan] = await Promise.all([
      findFatAccount(db, { codes: ['1-1200'], names: ['piutang usaha', 'piutang'], category: 'ASSET' }),
      findFatAccount(db, { codes: ['4-1100', '4-1000'], names: ['penjualan', 'pendapatan'], category: 'REVENUE' }),
      findFatAccount(db, { codes: ['2-1200'], names: ['ppn keluaran', 'ppn keluar'], category: 'LIABILITY' }),
      findFatAccount(db, { codes: ['5-1100', '5-1000'], names: ['harga pokok penjualan', 'hpp'], category: 'COGS' }),
      findFatAccount(db, { codes: ['1-1300'], names: ['persediaan'], category: 'ASSET' }),
    ]);
    if (!piutang || !penjualan) return { journalId: null, reason: 'Akun Piutang/Penjualan tidak ditemukan di CoA.' };
    if (opts.invoice.taxAmount > 0 && !ppnKeluaran) return { journalId: null, reason: 'Akun PPN Keluaran tidak ditemukan di CoA.' };

    const lines: Array<{ accountId: number; debit: number; credit: number; memo?: string }> = [
      { accountId: piutang.id, debit: opts.invoice.totalAmount, credit: 0, memo: `Piutang ${opts.invoice.invoiceNo}` },
      { accountId: penjualan.id, debit: 0, credit: opts.invoice.subtotal, memo: 'Penjualan' },
    ];
    if (opts.invoice.taxAmount > 0 && ppnKeluaran) {
      lines.push({ accountId: ppnKeluaran.id, debit: 0, credit: opts.invoice.taxAmount, memo: 'PPN Keluaran' });
    }
    const fifoHpp = await computeFifoHpp(db, opts.items, opts.invoice.date);
    if (fifoHpp > 0 && hpp && persediaan) {
      lines.push({ accountId: hpp.id, debit: fifoHpp, credit: 0, memo: 'HPP FIFO' });
      lines.push({ accountId: persediaan.id, debit: 0, credit: fifoHpp, memo: 'Persediaan keluar' });
    }
    return createAutoJournal(db, { entity: opts.entity, date: opts.invoice.date, description, sourceType, sourceId: String(opts.invoice.id), createdBy: opts.createdBy, lines });
  }

  const [persediaan, ppnMasukan, hutang] = await Promise.all([
    findFatAccount(db, { codes: ['1-1300'], names: ['persediaan'], category: 'ASSET' }),
    findFatAccount(db, { codes: ['1-1400'], names: ['ppn masukan', 'ppn masuk'], category: 'ASSET' }),
    findFatAccount(db, { codes: ['2-1100'], names: ['hutang usaha', 'utang usaha'], category: 'LIABILITY' }),
  ]);
  if (!persediaan || !hutang) return { journalId: null, reason: 'Akun Persediaan/Hutang tidak ditemukan di CoA.' };
  if (opts.invoice.taxAmount > 0 && !ppnMasukan) return { journalId: null, reason: 'Akun PPN Masukan tidak ditemukan di CoA.' };

  const lines: Array<{ accountId: number; debit: number; credit: number; memo?: string }> = [
    { accountId: persediaan.id, debit: opts.invoice.subtotal, credit: 0, memo: 'Persediaan masuk' },
  ];
  if (opts.invoice.taxAmount > 0 && ppnMasukan) {
    lines.push({ accountId: ppnMasukan.id, debit: opts.invoice.taxAmount, credit: 0, memo: 'PPN Masukan' });
  }
  lines.push({ accountId: hutang.id, debit: 0, credit: opts.invoice.totalAmount, memo: `Hutang ${opts.invoice.invoiceNo}` });

  return createAutoJournal(db, { entity: opts.entity, date: opts.invoice.date, description, sourceType, sourceId: String(opts.invoice.id), createdBy: opts.createdBy, lines });
}

export async function createPaymentAutoJournal(
  db: any,
  opts: {
    entity: string;
    invoice: { id: number; type: string; invoiceNo: string };
    payment: { id: number; amount: number; date: string; cashAccountId: number | null };
    createdBy?: string;
  }
): Promise<AutoJournalResult> {
  const isAr = String(opts.invoice.type).toUpperCase() === 'AR';
  const piutang = await findFatAccount(db, { codes: ['1-1200'], names: ['piutang usaha', 'piutang'], category: 'ASSET' });
  const hutang = await findFatAccount(db, { codes: ['2-1100'], names: ['hutang usaha', 'utang usaha'], category: 'LIABILITY' });

  let cash: FatAccountRef | null = null;
  if (opts.payment.cashAccountId) {
    const rows = await db.select({ id: fatAccounts.id, code: fatAccounts.code, name: fatAccounts.name }).from(fatAccounts).where(eq(fatAccounts.id, opts.payment.cashAccountId)).limit(1);
    cash = rows[0] ?? null;
  }
  if (!cash) cash = await findFatAccount(db, { codes: ['1-1000', '1-1100'], names: ['kas', 'bank'], category: 'ASSET' });
  if (!cash) return { journalId: null, reason: 'Akun kas/bank tidak ditemukan di CoA.' };

  const lines: Array<{ accountId: number; debit: number; credit: number; memo?: string }> = [];
  if (isAr) {
    if (!piutang) return { journalId: null, reason: 'Akun Piutang Usaha tidak ditemukan di CoA.' };
    lines.push({ accountId: cash.id, debit: opts.payment.amount, credit: 0, memo: 'Penerimaan kas/bank' });
    lines.push({ accountId: piutang.id, debit: 0, credit: opts.payment.amount, memo: `Pelunasan ${opts.invoice.invoiceNo}` });
  } else {
    if (!hutang) return { journalId: null, reason: 'Akun Hutang Usaha tidak ditemukan di CoA.' };
    lines.push({ accountId: hutang.id, debit: opts.payment.amount, credit: 0, memo: `Pelunasan ${opts.invoice.invoiceNo}` });
    lines.push({ accountId: cash.id, debit: 0, credit: opts.payment.amount, memo: 'Pengeluaran kas/bank' });
  }

  return createAutoJournal(db, {
    entity: opts.entity,
    date: opts.payment.date,
    description: `Pelunasan ${opts.invoice.invoiceNo}`,
    sourceType: 'PAYMENT',
    sourceId: String(opts.payment.id),
    createdBy: opts.createdBy,
    lines,
  });
}
