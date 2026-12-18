import { and, eq, notInArray, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { fatInvoices, masterBarang, outboundLog, pengajuanOrder, pengajuanOrderItems } from '@/db/schema/warehouse';
import { canAccessFat } from '@/lib/fat-access';
import { jsonError, requireWarehouseContext } from '@/lib/warehouse-api';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

export async function GET(request: Request, { params }: { params: Promise<{ entity: string }> }) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const { db, entity, session } = ctx;
    if (!canAccessFat(session.role)) return jsonError('Akses ditolak. Modul FAT hanya untuk FINANCE/ACCOUNTING/TAX/SPV/SUPERVISOR/HOD/SUPER_ADMIN.', 403);

    const url = new URL(request.url);
    const type = (url.searchParams.get('type') || 'AR').trim().toUpperCase();
    if (type !== 'AR' && type !== 'AP') return jsonError('type harus AR atau AP.');
    const ref = (url.searchParams.get('ref') || '').trim();

    // Detail item untuk referensi terpilih.
    if (ref) {
      if (type === 'AR') {
        const rows = await db
          .select({
            kodeBarang: outboundLog.kodeBarang,
            namaBarang: outboundLog.namaBarang,
            qty: outboundLog.qty,
            unitPrice: sql<string>`coalesce(${masterBarang.hppSatuan}, 0)`,
          })
          .from(outboundLog)
          .leftJoin(masterBarang, eq(masterBarang.kodeBarang, outboundLog.kodeBarang))
          .where(eq(outboundLog.noDo, ref));
        return NextResponse.json({ ok: true, entity, type, items: rows.map((r) => ({ ...r, qty: toNum(r.qty), unitPrice: toNum(r.unitPrice) })) });
      }

      const poRows = await db.select({ id: pengajuanOrder.id, supplier: pengajuanOrder.supplier }).from(pengajuanOrder).where(eq(pengajuanOrder.noPoSupplier, ref)).limit(1);
      if (!poRows[0]) return NextResponse.json({ ok: true, entity, type, items: [] });
      const lines = await db
        .select({ kodeBarang: pengajuanOrderItems.kodeBarang, namaBarang: pengajuanOrderItems.namaBarang, qty: pengajuanOrderItems.qtyOrder, unitPrice: pengajuanOrderItems.hargaSatuan })
        .from(pengajuanOrderItems)
        .where(eq(pengajuanOrderItems.pengajuanId, poRows[0].id));
      return NextResponse.json({
        ok: true,
        entity,
        type,
        partnerName: poRows[0].supplier,
        items: lines.map((r) => ({ ...r, qty: toNum(r.qty), unitPrice: toNum(r.unitPrice) })),
      });
    }

    // Daftar sumber yang belum difakturkan (status bukan VOID).
    const invoicedRows = await db
      .select({ ref: fatInvoices.refDoOrPo })
      .from(fatInvoices)
      .where(and(sql`upper(trim(${fatInvoices.status})) <> 'VOID'`, sql`${fatInvoices.refDoOrPo} is not null`));
    const invoiced = Array.from(new Set(invoicedRows.map((r) => String(r.ref || '').trim()).filter(Boolean)));

    if (type === 'AR') {
      const conds = [sql`upper(trim(${outboundLog.status})) in ('DISPATCHED', 'DELIVERED')`];
      if (invoiced.length) conds.push(notInArray(outboundLog.noDo, invoiced));
      const rows = await db
        .select({
          ref: outboundLog.noDo,
          partnerName: sql<string>`max(coalesce(${outboundLog.namaOutlet}, ${outboundLog.kodeOutlet}))`,
          date: sql<string>`max(${outboundLog.tanggalOrder})`,
          totalQty: sql<string>`coalesce(sum(${outboundLog.qty}), 0)`,
          skuCount: sql<number>`count(distinct ${outboundLog.kodeBarang})::int`,
        })
        .from(outboundLog)
        .where(and(...conds))
        .groupBy(outboundLog.noDo)
        .orderBy(sql`max(${outboundLog.tanggalOrder}) desc`)
        .limit(100);
      return NextResponse.json({ ok: true, entity, type, rows: rows.map((r) => ({ ...r, totalQty: toNum(r.totalQty) })) });
    }

    const conds = [sql`upper(trim(${pengajuanOrder.status})) in ('ON_PROGRESS', 'PARTIAL', 'COMPLETED')`];
    if (invoiced.length) conds.push(notInArray(pengajuanOrder.noPoSupplier, invoiced));
    const rows = await db
      .select({
        ref: pengajuanOrder.noPoSupplier,
        partnerName: sql<string>`max(coalesce(${pengajuanOrder.supplier}, '-'))`,
        date: sql<string>`max(${pengajuanOrder.tanggalPengajuan})`,
        totalQty: sql<string>`coalesce(sum(${pengajuanOrder.qtyOrder}), 0)`,
        totalNilai: sql<string>`coalesce(sum(${pengajuanOrder.totalNilai}), 0)`,
      })
      .from(pengajuanOrder)
      .where(and(...conds))
      .groupBy(pengajuanOrder.noPoSupplier)
      .orderBy(sql`max(${pengajuanOrder.tanggalPengajuan}) desc`)
      .limit(100);
    return NextResponse.json({ ok: true, entity, type, rows: rows.map((r) => ({ ...r, totalQty: toNum(r.totalQty), totalNilai: toNum(r.totalNilai) })) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal memuat sumber faktur.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
