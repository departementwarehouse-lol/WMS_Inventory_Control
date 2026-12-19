import { and, eq, gte, ilike, inArray, lte, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { masterBarang, pengajuanOrder, pengajuanOrderItems } from '@/db/schema/warehouse';
import { formatDocumentNumber } from '@/lib/company-profile';
import { normalizeDateToWitaIso, normalizeNumber } from '@/lib/normalize';
import { getTodayWitaIso } from '@/lib/warehouse';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';
import type { WarehouseEntity } from '@/lib/entity';

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}
function roleUpper(role: unknown): string {
  return String(role ?? '').trim().toUpperCase();
}
function canCreateProcurement(role: unknown): boolean {
  return ['STAFF', 'FINANCE', 'SPV', 'SUPERVISOR', 'HOD', 'SUPER_ADMIN'].includes(roleUpper(role));
}

async function generateNoPo(db: any, entity: WarehouseEntity, tanggal: string): Promise<string> {
  const year = tanggal.slice(0, 4) || String(new Date().getFullYear());
  const start = `${year}-01-01`;
  const end = `${year}-12-31`;
  const countRows = await db.select({ c: sql<number>`count(*)::int` }).from(pengajuanOrder)
    .where(and(gte(pengajuanOrder.tanggalPengajuan, start), lte(pengajuanOrder.tanggalPengajuan, end), eq(pengajuanOrder.jenisDokumen, 'TANPA_KESEPAKATAN')));
  const seq = toNum(countRows[0]?.c) + 1;
  for (let i = 0; i < 30; i++) {
    const candidate = formatDocumentNumber(entity, seq + i, tanggal, 'TANPA_KESEPAKATAN');
    const exists = await db.select({ id: pengajuanOrder.id }).from(pengajuanOrder).where(eq(pengajuanOrder.noPoSupplier, candidate)).limit(1);
    if (!exists[0]) return candidate;
  }
  return formatDocumentNumber(entity, seq + (Date.now() % 1000), tanggal, 'TANPA_KESEPAKATAN');
}

export async function POST(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canCreateProcurement(session.role)) return jsonError('Akses ditolak. Role Anda tidak dapat import PO.', 403);

    const body = await request.json().catch(() => null) as { rows?: Array<Record<string, unknown>> } | null;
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

    const allCodes = Array.from(new Set(rows.map((r) => String(r.kode_barang ?? '').trim()).filter(Boolean)));
    const skuRows = allCodes.length ? await db.select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang }).from(masterBarang).where(inArray(masterBarang.kodeBarang, allCodes)) : [];
    const skuMap = new Map(skuRows.map((r) => [r.kodeBarang, r.namaBarang]));

    let docs = 0;
    let itemCount = 0;
    let failedGroups = 0;

    for (const [groupKey, groupRows] of groups.entries()) {
      try {
        const first = groupRows[0] ?? {};
        const tanggal = normalizeDateToWitaIso(first.tanggal) || getTodayWitaIso();
        const supplier = String(first.supplier ?? '').trim() || null;
        const catatan = String(first.catatan ?? '').trim() || null;

        const items: Array<{ kodeBarang: string; namaBarang: string; qty: number; hargaSatuan: number; totalNilai: number }> = [];
        for (const r of groupRows) {
          const kodeBarang = String(r.kode_barang ?? '').trim();
          const qty = round2(Math.max(0, normalizeNumber(r.qty, NaN)));
          const hargaSatuan = round2(Math.max(0, normalizeNumber(r.harga_satuan, 0)));
          if (!kodeBarang) throw new Error('kode_barang wajib diisi.');
          if (!skuMap.has(kodeBarang)) throw new Error(`SKU ${kodeBarang} tidak ditemukan.`);
          if (!Number.isFinite(qty) || qty <= 0) throw new Error('qty harus lebih dari 0.');
          items.push({ kodeBarang, namaBarang: skuMap.get(kodeBarang) || kodeBarang, qty, hargaSatuan, totalNilai: round2(qty * hargaSatuan) });
        }
        if (items.length === 0) throw new Error('Minimal 1 item PO.');

        const totalQty = round2(items.reduce((a, it) => a + it.qty, 0));
        const totalNilai = round2(items.reduce((a, it) => a + it.totalNilai, 0));
        const noPoSupplier = await generateNoPo(db, entity, tanggal);

        const inserted = await db.insert(pengajuanOrder).values({
          noPoSupplier,
          tanggalPengajuan: tanggal,
          supplier,
          kodeBarang: items[0].kodeBarang,
          namaBarang: items[0].namaBarang,
          qtyOrder: String(totalQty),
          qtyTerealisasi: '0',
          perihal: catatan,
          hargaSatuan: String(items[0].hargaSatuan),
          totalNilai: String(totalNilai),
          status: 'PENDING_APPROVAL',
          jenisDokumen: 'TANPA_KESEPAKATAN',
          catatan,
        }).returning({ id: pengajuanOrder.id, noPoSupplier: pengajuanOrder.noPoSupplier });
        const header = inserted[0];
        if (!header) throw new Error('gagal membuat header PO.');

        try {
          for (const it of items) {
            await db.insert(pengajuanOrderItems).values({
              pengajuanId: header.id,
              kodeBarang: it.kodeBarang,
              namaBarang: it.namaBarang,
              qtyOrder: String(it.qty),
              qtyTerealisasi: '0',
              hargaSatuan: String(it.hargaSatuan),
              totalNilai: String(it.totalNilai),
            });
          }
        } catch (lineError) {
          try { await db.delete(pengajuanOrderItems).where(eq(pengajuanOrderItems.pengajuanId, header.id)); } catch { /* best effort */ }
          try { await db.delete(pengajuanOrder).where(eq(pengajuanOrder.id, header.id)); } catch { /* best effort */ }
          throw lineError;
        }

        docs += 1;
        itemCount += items.length;
      } catch (groupError) {
        failedGroups += 1;
        errors.push({ group: groupKey, error: groupError instanceof Error ? groupError.message : 'Gagal membuat PO.' });
      }
    }

    return NextResponse.json({ ok: true, entity, summary: { docs, items: itemCount, failedGroups }, errors });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal import PO.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
