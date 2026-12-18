import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatAccounts } from '@/db/schema/warehouse';
import { canAccessFat } from '@/lib/fat-access';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

const CATEGORIES = ['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'COGS', 'EXPENSE'];
const NORMAL_BALANCES = ['DEBIT', 'CREDIT'];

function truthy(v: unknown): boolean {
  const s = String(v ?? '').trim().toLowerCase();
  if (s === '') return true;
  return !['false', '0', 'tidak', 'no', 'nonaktif'].includes(s);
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

    let success = 0;
    const errors: Array<{ row: number; code?: string; error: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      const code = String(r.code ?? '').trim();
      const name = String(r.name ?? '').trim();
      const category = String(r.category ?? '').trim().toUpperCase();
      const normalBalance = String(r.normal_balance ?? r.normalBalance ?? '').trim().toUpperCase();
      const parentCode = String(r.parent_code ?? '').trim() || null;
      const isActive = truthy(r.is_active);

      if (!code) { errors.push({ row: i + 2, error: 'code wajib diisi.' }); continue; }
      if (!name) { errors.push({ row: i + 2, code, error: 'name wajib diisi.' }); continue; }
      if (!CATEGORIES.includes(category)) { errors.push({ row: i + 2, code, error: 'category tidak valid.' }); continue; }
      if (!NORMAL_BALANCES.includes(normalBalance)) { errors.push({ row: i + 2, code, error: 'normal_balance tidak valid.' }); continue; }

      try {
        await db.insert(fatAccounts).values({ code, name, category, parentCode, normalBalance, isActive })
          .onConflictDoUpdate({
            target: fatAccounts.code,
            set: { name, category, parentCode, normalBalance, isActive },
          });
        success += 1;
      } catch (insertError) {
        errors.push({ row: i + 2, code, error: insertError instanceof Error ? insertError.message : 'Gagal menyimpan baris.' });
      }
    }

    return NextResponse.json({ ok: true, entity, summary: { success, failed: errors.length }, errors });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal import CoA.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
