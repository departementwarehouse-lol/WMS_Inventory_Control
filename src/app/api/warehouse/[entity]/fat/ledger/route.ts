import { and, asc, eq, gte, lte, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatAccounts, fatJournalEntries, fatJournalLines } from '@/db/schema/warehouse';
import { getTodayWitaIso, normalizeDateRange } from '@/lib/warehouse';
import { canAccessFat } from '@/lib/user-admin';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}
function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export async function GET(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const url = new URL(request.url);
    const fallbackMonth = getTodayWitaIso().slice(0, 7);
    const range = normalizeDateRange({ month: url.searchParams.get('month'), from: url.searchParams.get('from'), to: url.searchParams.get('to') }, fallbackMonth);
    if (!range) return jsonError('Parameter tanggal tidak valid. Gunakan month=YYYY-MM dan/atau from/to=YYYY-MM-DD (from <= to).');
    const { month, from, to } = range;

    const accountIdRaw = Number(url.searchParams.get('accountId'));
    const accountCode = (url.searchParams.get('accountCode') || '').trim();

    let account: { id: number; code: string; name: string; normalBalance: string } | null = null;
    if (Number.isFinite(accountIdRaw) && accountIdRaw > 0) {
      const r = await db.select({ id: fatAccounts.id, code: fatAccounts.code, name: fatAccounts.name, normalBalance: fatAccounts.normalBalance }).from(fatAccounts).where(eq(fatAccounts.id, accountIdRaw)).limit(1);
      account = r[0] ?? null;
    } else if (accountCode) {
      const r = await db.select({ id: fatAccounts.id, code: fatAccounts.code, name: fatAccounts.name, normalBalance: fatAccounts.normalBalance }).from(fatAccounts).where(eq(fatAccounts.code, accountCode)).limit(1);
      account = r[0] ?? null;
    }

    const openingRows = account
      ? await db
          .select({ total: sql<string>`coalesce(sum(${fatJournalLines.debit} - ${fatJournalLines.credit}), 0)` })
          .from(fatJournalLines)
          .innerJoin(fatJournalEntries, eq(fatJournalLines.journalId, fatJournalEntries.id))
          .where(and(eq(fatJournalEntries.status, 'POSTED'), eq(fatJournalLines.accountId, account.id), sql`${fatJournalEntries.date} < ${from}`))
      : [];
    const openingBalance = toNum(openingRows[0]?.total);

    const mutationRows = account
      ? await db
          .select({
            lineId: fatJournalLines.id,
            journalId: fatJournalEntries.id,
            date: fatJournalEntries.date,
            journalNo: fatJournalEntries.journalNo,
            description: fatJournalEntries.description,
            memo: fatJournalLines.memo,
            debit: fatJournalLines.debit,
            credit: fatJournalLines.credit,
          })
          .from(fatJournalLines)
          .innerJoin(fatJournalEntries, eq(fatJournalLines.journalId, fatJournalEntries.id))
          .where(and(eq(fatJournalEntries.status, 'POSTED'), eq(fatJournalLines.accountId, account.id), gte(fatJournalEntries.date, from), lte(fatJournalEntries.date, to)))
          .orderBy(asc(fatJournalEntries.date), asc(fatJournalEntries.id), asc(fatJournalLines.id))
      : [];

    let running = openingBalance;
    const rows = mutationRows.map((r) => {
      const debit = toNum(r.debit);
      const credit = toNum(r.credit);
      running = round2(running + debit - credit);
      return { ...r, debit, credit, saldo: running };
    });

    // Neraca saldo kumulatif s.d. akhir periode.
    const trialRaw = await db
      .select({
        accountId: fatAccounts.id,
        code: fatAccounts.code,
        name: fatAccounts.name,
        normalBalance: fatAccounts.normalBalance,
        debit: sql<string>`coalesce(sum(${fatJournalLines.debit}), 0)`,
        credit: sql<string>`coalesce(sum(${fatJournalLines.credit}), 0)`,
      })
      .from(fatJournalLines)
      .innerJoin(fatJournalEntries, eq(fatJournalLines.journalId, fatJournalEntries.id))
      .innerJoin(fatAccounts, eq(fatJournalLines.accountId, fatAccounts.id))
      .where(and(eq(fatJournalEntries.status, 'POSTED'), lte(fatJournalEntries.date, to)))
      .groupBy(fatAccounts.id, fatAccounts.code, fatAccounts.name, fatAccounts.normalBalance)
      .orderBy(asc(fatAccounts.code));

    const trialBalance = trialRaw.map((r) => {
      const debit = toNum(r.debit);
      const credit = toNum(r.credit);
      return { accountId: r.accountId, code: r.code, name: r.name, normalBalance: r.normalBalance, debit, credit, saldo: round2(debit - credit) };
    });

    return NextResponse.json({
      ok: true,
      entity,
      filters: { month, from, to, accountId: account?.id ?? null },
      account,
      openingBalance,
      rows,
      trialBalance,
      totals: {
        debit: round2(rows.reduce((a, r) => a + r.debit, 0)),
        credit: round2(rows.reduce((a, r) => a + r.credit, 0)),
        saldo: round2(trialBalance.reduce((a, r) => a + r.saldo, 0)),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal memuat buku besar.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
