import { and, asc, desc, eq, gte, ilike, inArray, lte, ne, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatAccounts, fatJournalEntries, fatJournalLines } from '@/db/schema/warehouse';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso, isIsoDateString } from '@/lib/warehouse';
import { canAccessFat } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

async function generateJournalNo(db: any, entity: string, period: string): Promise<string> {
  const prefix = `JU/${entity}/${period}/`;
  const countRows = await db.select({ total: sql<number>`count(*)::int` }).from(fatJournalEntries).where(ilike(fatJournalEntries.journalNo, `${prefix}%`));
  const seq = toNum(countRows[0]?.total) + 1;
  for (let i = 0; i < 30; i++) {
    const candidate = `${prefix}${String(seq + i).padStart(3, '0')}`;
    const exists = await db.select({ id: fatJournalEntries.id }).from(fatJournalEntries).where(eq(fatJournalEntries.journalNo, candidate)).limit(1);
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
    const status = (url.searchParams.get('status') || '').trim().toUpperCase();
    const from = (url.searchParams.get('from') || '').trim();
    const to = (url.searchParams.get('to') || '').trim();
    const limit = Math.min(200, Math.max(1, Number(url.searchParams.get('limit') || 100)));

    const conditions = [] as any[];
    if (status && status !== 'ALL') conditions.push(eq(fatJournalEntries.status, status));
    if (from && isIsoDateString(from)) conditions.push(gte(fatJournalEntries.date, from));
    if (to && isIsoDateString(to)) conditions.push(lte(fatJournalEntries.date, to));

    const entries = await db
      .select()
      .from(fatJournalEntries)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(fatJournalEntries.date), desc(fatJournalEntries.id))
      .limit(limit);

    const ids = entries.map((e) => e.id);
    const lines = ids.length
      ? await db.select().from(fatJournalLines).where(inArray(fatJournalLines.journalId, ids)).orderBy(asc(fatJournalLines.id))
      : [];
    const linesByJournal = new Map<number, any[]>();
    for (const line of lines) {
      const arr = linesByJournal.get(line.journalId) ?? [];
      arr.push({ ...line, debit: toNum(line.debit), credit: toNum(line.credit) });
      linesByJournal.set(line.journalId, arr);
    }

    return NextResponse.json({
      ok: true,
      entity,
      rows: entries.map((e) => {
        const journalLines = linesByJournal.get(e.id) ?? [];
        return {
          ...e,
          lines: journalLines,
          totalDebit: round2(journalLines.reduce((a, l) => a + toNum(l.debit), 0)),
          totalCredit: round2(journalLines.reduce((a, l) => a + toNum(l.credit), 0)),
        };
      }),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal memuat jurnal.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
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

    const date = normalizeDateToWitaIso(body.date) || getTodayWitaIso();
    const periodRaw = String(body.period ?? '').trim();
    const period = /^\d{4}-\d{2}$/.test(periodRaw) ? periodRaw : date.slice(0, 7);
    const description = String(body.description ?? '').trim() || null;
    const sourceType = String(body.sourceType ?? '').trim() || null;
    const sourceId = String(body.sourceId ?? '').trim() || null;
    const createdBy = String(body.createdBy ?? '').trim() || session.namaLengkap || session.username;

    const rawLines = Array.isArray(body.lines) ? body.lines : [];
    if (rawLines.length < 2) return jsonError('Jurnal minimal 2 baris (double-entry).');

    const lines: Array<{ accountId: number; debit: number; credit: number; memo: string | null }> = [];
    for (let i = 0; i < rawLines.length; i++) {
      const it = (rawLines[i] ?? {}) as Record<string, unknown>;
      const accountId = Number(it.accountId);
      const debit = round2(Math.max(0, normalizeNumber(it.debit, 0)));
      const credit = round2(Math.max(0, normalizeNumber(it.credit, 0)));
      if (!Number.isFinite(accountId) || accountId <= 0) return jsonError(`Baris #${i + 1}: accountId tidak valid.`);
      if (debit <= 0 && credit <= 0) return jsonError(`Baris #${i + 1}: debit atau kredit harus lebih dari 0.`);
      if (debit > 0 && credit > 0) return jsonError(`Baris #${i + 1}: isi salah satu (debit atau kredit), bukan keduanya.`);
      lines.push({ accountId, debit, credit, memo: String(it.memo ?? '').trim() || null });
    }

    const totalDebit = round2(lines.reduce((a, l) => a + l.debit, 0));
    const totalCredit = round2(lines.reduce((a, l) => a + l.credit, 0));
    if (totalDebit <= 0) return jsonError('Total debit/kredit harus lebih dari 0.');
    if (Math.abs(totalDebit - totalCredit) > 0.005) return jsonError(`Jurnal tidak seimbang. Debit ${totalDebit} vs Kredit ${totalCredit}.`);

    const accountIds = Array.from(new Set(lines.map((l) => l.accountId)));
    const accountRows = await db.select({ id: fatAccounts.id }).from(fatAccounts).where(inArray(fatAccounts.id, accountIds));
    const foundIds = new Set(accountRows.map((r) => r.id));
    for (const id of accountIds) {
      if (!foundIds.has(id)) return jsonError(`Akun id ${id} tidak ditemukan.`, 404);
    }

    if (sourceType && sourceId) {
      const dup = await db
        .select({ id: fatJournalEntries.id })
        .from(fatJournalEntries)
        .where(and(eq(fatJournalEntries.sourceType, sourceType), eq(fatJournalEntries.sourceId, sourceId), ne(fatJournalEntries.status, 'VOID')))
        .limit(1);
      if (dup[0]) return jsonError(`Jurnal dengan sourceType/sourceId yang sama sudah ada (#${dup[0].id}).`, 409);
    }

    const journalNo = String(body.journalNo ?? '').trim() || await generateJournalNo(db, entity, period);
    const dupNo = await db.select({ id: fatJournalEntries.id }).from(fatJournalEntries).where(eq(fatJournalEntries.journalNo, journalNo)).limit(1);
    if (dupNo[0]) return jsonError(`Nomor jurnal ${journalNo} sudah ada.`, 409);

    const inserted = await db.insert(fatJournalEntries).values({
      journalNo,
      date,
      period,
      description,
      sourceType,
      sourceId,
      status: 'DRAFT',
      createdBy,
    }).returning();
    const entry = inserted[0];
    if (!entry) return jsonError('Gagal membuat jurnal.', 500);

    const insertedLines: any[] = [];
    try {
      for (const line of lines) {
        const res = await db.insert(fatJournalLines).values({
          journalId: entry.id,
          accountId: line.accountId,
          debit: String(line.debit),
          credit: String(line.credit),
          memo: line.memo,
        }).returning();
        if (res[0]) insertedLines.push(res[0]);
      }
    } catch (lineError) {
      // Kompensasi manual (neon-http tanpa transaksi).
      try { await db.delete(fatJournalLines).where(eq(fatJournalLines.journalId, entry.id)); } catch { /* best effort */ }
      try { await db.delete(fatJournalEntries).where(eq(fatJournalEntries.id, entry.id)); } catch { /* best effort */ }
      throw lineError;
    }

    return NextResponse.json({
      ok: true,
      entity,
      row: {
        ...entry,
        lines: insertedLines.map((l) => ({ ...l, debit: toNum(l.debit), credit: toNum(l.credit) })),
        totalDebit,
        totalCredit,
      },
    }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal menyimpan jurnal.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
