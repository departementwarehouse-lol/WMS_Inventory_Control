import { eq, ilike, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatAccounts, fatJournalEntries, fatJournalLines } from '@/db/schema/warehouse';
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

export async function POST(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const body = await request.json().catch(() => null) as { rows?: Array<Record<string, unknown>>; post?: boolean } | null;
    const rows = Array.isArray(body?.rows) ? body!.rows : null;
    if (!rows) return jsonError('Body JSON tidak valid. Harus berisi { rows: [...] }.');
    if (rows.length === 0) return jsonError('Tidak ada baris untuk diimport.');
    if (rows.length > 1000) return jsonError('Maksimal 1000 baris per import.');
    const postAfter = body?.post === true;

    const accountRows = await db.select({ id: fatAccounts.id, code: fatAccounts.code }).from(fatAccounts);
    const accountByCode = new Map(accountRows.map((a) => [String(a.code).trim().toLowerCase(), a.id]));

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

    let journals = 0;
    let lines = 0;
    let failedGroups = 0;
    const createdBy = session.namaLengkap || session.username;

    for (const [groupKey, groupRows] of groups.entries()) {
      try {
        const first = groupRows[0] ?? {};
        const date = normalizeDateToWitaIso(first.tanggal) || getTodayWitaIso();
        const periodRaw = String(first.periode ?? '').trim();
        const period = /^\d{4}-\d{2}$/.test(periodRaw) ? periodRaw : date.slice(0, 7);
        const description = String(first.deskripsi ?? '').trim() || `Import jurnal ${groupKey}`;

        const parsedLines: Array<{ accountId: number; debit: number; credit: number; memo: string | null }> = [];
        for (const r of groupRows) {
          const kodeAkun = String(r.kode_akun ?? '').trim();
          const accountId = accountByCode.get(kodeAkun.toLowerCase());
          if (!accountId) throw new Error(`kode_akun ${kodeAkun || '(kosong)'} tidak ditemukan.`);
          const debit = round2(Math.max(0, normalizeNumber(r.debit, 0)));
          const credit = round2(Math.max(0, normalizeNumber(r.kredit, 0)));
          if (debit <= 0 && credit <= 0) throw new Error('debit/kredit harus lebih dari 0.');
          if (debit > 0 && credit > 0) throw new Error('isi salah satu (debit atau kredit), bukan keduanya.');
          parsedLines.push({ accountId, debit, credit, memo: String(r.memo ?? '').trim() || null });
        }

        const totalDebit = round2(parsedLines.reduce((a, l) => a + l.debit, 0));
        const totalCredit = round2(parsedLines.reduce((a, l) => a + l.credit, 0));
        if (parsedLines.length < 2 || totalDebit <= 0 || Math.abs(totalDebit - totalCredit) > 0.005) {
          throw new Error(`jurnal tidak balance (D ${totalDebit} / K ${totalCredit}).`);
        }

        const journalNo = await generateJournalNo(db, entity, period);
        const inserted = await db.insert(fatJournalEntries).values({
          journalNo,
          date,
          period,
          description,
          sourceType: 'IMPORT',
          sourceId: groupKey,
          status: postAfter ? 'POSTED' : 'DRAFT',
          createdBy,
        }).returning();
        const entry = inserted[0];
        if (!entry) throw new Error('gagal membuat header jurnal.');

        try {
          for (const l of parsedLines) {
            await db.insert(fatJournalLines).values({ journalId: entry.id, accountId: l.accountId, debit: String(l.debit), credit: String(l.credit), memo: l.memo });
          }
        } catch (lineError) {
          try { await db.delete(fatJournalLines).where(eq(fatJournalLines.journalId, entry.id)); } catch { /* best effort */ }
          try { await db.delete(fatJournalEntries).where(eq(fatJournalEntries.id, entry.id)); } catch { /* best effort */ }
          throw lineError;
        }

        journals += 1;
        lines += parsedLines.length;
      } catch (groupError) {
        failedGroups += 1;
        errors.push({ group: groupKey, error: groupError instanceof Error ? groupError.message : 'Gagal membuat jurnal.' });
      }
    }

    return NextResponse.json({ ok: true, entity, summary: { journals, lines, failedGroups }, errors });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal import jurnal.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
