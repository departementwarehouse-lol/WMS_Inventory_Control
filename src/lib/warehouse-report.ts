import { and, asc, desc, eq, gte, ilike, lt, lte, or, sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { inboundLog, masterBarang, outboundLog, pengajuanOrder, stockOpname, fatAccounts, fatJournalEntries, fatJournalLines, fatInvoices } from '@/db/schema/warehouse';
import { computeFifoLayers } from '@/lib/fifo';
import { getTodayWitaIso, isIsoDateString, monthRange, normalizeMonthFilter, diffDaysIso } from '@/lib/warehouse';
import { canAccessFat, canViewOpnameResults } from '@/lib/user-admin';
import type { WarehouseDb } from '@/db';
import type { WarehouseEntity } from '@/lib/entity';

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

const INBOUND_ACCEPTED_SQL = sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'RECEIVED', 'PUTAWAY COMPLETED')`;
const OUTBOUND_DEDUCTED_SQL = sql`upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED', 'DELIVERED')`;

export async function buildWarehouseReport(
  ctx: { db: WarehouseDb; entity: WarehouseEntity; session: { role: string } },
  searchParams: URLSearchParams
) {
    const { db, entity, session } = ctx;
    const month = normalizeMonthFilter(searchParams.get('month'));
    const allDates = String(searchParams.get('allDates') || '').toLowerCase() === 'true';
    const fromRaw = (searchParams.get('from') || '').trim();
    const toRaw = (searchParams.get('to') || '').trim();
    if (fromRaw && !isIsoDateString(fromRaw)) {
      return NextResponse.json({ ok: false, error: 'Parameter from tidak valid. Gunakan YYYY-MM-DD.' }, { status: 400 });
    }
    if (toRaw && !isIsoDateString(toRaw)) {
      return NextResponse.json({ ok: false, error: 'Parameter to tidak valid. Gunakan YYYY-MM-DD.' }, { status: 400 });
    }
    if (fromRaw && toRaw && fromRaw > toRaw) {
      return NextResponse.json({ ok: false, error: 'Parameter tanggal tidak valid (from harus <= to).' }, { status: 400 });
    }

    const monthBounds = month && !(allDates && !fromRaw && !toRaw) ? monthRange(month) : null;
    const start = fromRaw || monthBounds?.start || null;
    const end = toRaw || monthBounds?.end || null;

    const dateConds = (col: any) => {
      const arr: any[] = [];
      if (start) arr.push(gte(col, start));
      if (end) arr.push(lte(col, end));
      return arr;
    };
    const whereOf = (arr: any[]) => (arr.length > 0 ? and(...arr) : undefined);

    // Basis tanggal opname: `periode` saat filter bulan dipakai (sinkron tab Opname),
    // `tanggal_so` hanya bila from/to spesifik, dan tanpa filter saat allDates.
    const opnameFilterConds = (): any[] => {
      if (fromRaw || toRaw) {
        const arr: any[] = [];
        if (start) arr.push(gte(stockOpname.tanggalSo, start));
        if (end) arr.push(lte(stockOpname.tanggalSo, end));
        return arr;
      }
      if (!allDates && month) return [eq(stockOpname.periode, month)];
      return [];
    };

    const inboundWhere = whereOf(dateConds(inboundLog.tanggal));
    const outboundWhere = whereOf(dateConds(outboundLog.tanggalOrder));
    const opnameWhere = whereOf(opnameFilterConds());
    const procurementWhere = whereOf(dateConds(pengajuanOrder.tanggalPengajuan));

    const deliveredGroup = db
      .select({
        noDo: outboundLog.noDo,
        maxSelisih: sql<number | null>`max(${outboundLog.selisihHari})`.as('max_selisih'),
      })
      .from(outboundLog)
      .where(whereOf([...dateConds(outboundLog.tanggalOrder), sql`upper(trim(${outboundLog.status})) = 'DELIVERED'`]))
      .groupBy(outboundLog.noDo)
      .as('delivered_group');

    const cutoff = end || getTodayWitaIso();

    const report = (searchParams.get('report') || '').trim().toLowerCase();
    const statusFilter = (() => {
      const s = (searchParams.get('status') || '').trim().toUpperCase();
      return s && s !== 'ALL' ? s : null;
    })();
    const q = (searchParams.get('q') || '').trim();
    const limit = Math.min(500, Math.max(1, Number(searchParams.get('limit') || 500)));
    const like = q ? `%${q}%` : '';
    const kodeBarangParam = (searchParams.get('kodeBarang') || '').trim();
    const ekspedisiParam = (searchParams.get('ekspedisi') || '').trim();
    const outletParam = (searchParams.get('outlet') || '').trim();
    const accountIdParam = (searchParams.get('accountId') || '').trim();
    const kodeAkunParam = (searchParams.get('kodeAkun') || '').trim();

    if (report && report !== 'summary') {
      const baseFilters = { month, from: start, to: end, allDates, status: statusFilter, q, ekspedisi: ekspedisiParam || null, outlet: outletParam || null, accountId: accountIdParam || null, kodeAkun: kodeAkunParam || null };

      switch (report) {
        case 'valuasi_fifo': {
          const [barangRows, fifoInboundRows, fifoOutboundRows] = await Promise.all([
            db.select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang, satuan: masterBarang.satuan, hppSatuan: masterBarang.hppSatuan, stokAwal: masterBarang.stokAwal, aktif: masterBarang.aktif }).from(masterBarang),
            db.select({ kodeBarang: inboundLog.kodeBarang, id: inboundLog.id, tanggal: inboundLog.tanggal, noDokumen: inboundLog.noDokumen, qtyLolosQc: inboundLog.qtyLolosQc, hargaSatuan: inboundLog.hargaSatuan }).from(inboundLog).where(and(INBOUND_ACCEPTED_SQL, lte(inboundLog.tanggal, cutoff))).orderBy(asc(inboundLog.tanggal), asc(inboundLog.id)),
            db.select({ kodeBarang: outboundLog.kodeBarang, id: outboundLog.id, tanggal: outboundLog.tanggalOrder, qty: outboundLog.qty }).from(outboundLog).where(and(OUTBOUND_DEDUCTED_SQL, lte(outboundLog.tanggalOrder, cutoff))).orderBy(asc(outboundLog.tanggalOrder), asc(outboundLog.id)),
          ]);
          const inBySku = new Map<string, Array<{ id: number; tanggal: string; noDokumen: string; qtyLolosQc: number; hargaSatuan: number }>>();
          for (const r of fifoInboundRows) {
            const arr = inBySku.get(r.kodeBarang) ?? [];
            arr.push({ id: r.id, tanggal: r.tanggal, noDokumen: r.noDokumen, qtyLolosQc: toNum(r.qtyLolosQc), hargaSatuan: toNum(r.hargaSatuan) });
            inBySku.set(r.kodeBarang, arr);
          }
          const outBySku = new Map<string, Array<{ id: number; tanggal: string; qty: number }>>();
          for (const r of fifoOutboundRows) {
            const arr = outBySku.get(r.kodeBarang) ?? [];
            arr.push({ id: r.id, tanggal: r.tanggal, qty: toNum(r.qty) });
            outBySku.set(r.kodeBarang, arr);
          }
          const qLower = q.toLowerCase();
          const rows: Array<Record<string, unknown>> = [];
          for (const b of barangRows) {
            if (!b.aktif) continue;
            if (qLower && !`${b.kodeBarang} ${b.namaBarang}`.toLowerCase().includes(qLower)) continue;
            const fifo = computeFifoLayers({
              stokAwal: toNum(b.stokAwal),
              fallbackHpp: toNum(b.hppSatuan),
              inboundLots: inBySku.get(b.kodeBarang) || [],
              outboundEvents: outBySku.get(b.kodeBarang) || [],
            });
            rows.push({ kodeBarang: b.kodeBarang, namaBarang: b.namaBarang, satuan: b.satuan, saldoAkhir: fifo.totalQtySisa, nilaiFifo: fifo.totalNilaiSisaFifo, rataRataBiaya: fifo.avgCostFifo });
          }
          rows.sort((a, b) => String(a.namaBarang || '').localeCompare(String(b.namaBarang || '')));
          const summary = {
            totalSku: rows.length,
            totalQty: rows.reduce((acc, r) => acc + toNum(r.saldoAkhir), 0),
            totalNilaiFifo: rows.reduce((acc, r) => acc + toNum(r.nilaiFifo), 0),
          };
          return NextResponse.json({ ok: true, entity, report, filters: baseFilters, rows: rows.slice(0, limit), summary });
        }

        case 'mutasi_stok': {
          const rangeIn = dateConds(inboundLog.tanggal);
          const rangeOut = dateConds(outboundLog.tanggalOrder);
          const toEndIn = end ? [lte(inboundLog.tanggal, end)] : [];
          const toEndOut = end ? [lte(outboundLog.tanggalOrder, end)] : [];
          const [barangRows, inRange, outRange, inToEnd, outToEnd] = await Promise.all([
            db.select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang, satuan: masterBarang.satuan, stokAwal: masterBarang.stokAwal, aktif: masterBarang.aktif }).from(masterBarang),
            db.select({ kodeBarang: inboundLog.kodeBarang, total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` }).from(inboundLog).where(and(INBOUND_ACCEPTED_SQL, ...rangeIn)).groupBy(inboundLog.kodeBarang),
            db.select({ kodeBarang: outboundLog.kodeBarang, total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog).where(and(OUTBOUND_DEDUCTED_SQL, ...rangeOut)).groupBy(outboundLog.kodeBarang),
            db.select({ kodeBarang: inboundLog.kodeBarang, total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` }).from(inboundLog).where(and(INBOUND_ACCEPTED_SQL, ...toEndIn)).groupBy(inboundLog.kodeBarang),
            db.select({ kodeBarang: outboundLog.kodeBarang, total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog).where(and(OUTBOUND_DEDUCTED_SQL, ...toEndOut)).groupBy(outboundLog.kodeBarang),
          ]);
          const mapOf = (arr: Array<{ kodeBarang: string; total: string }>) => new Map(arr.map((r) => [r.kodeBarang, toNum(r.total)]));
          const inRangeMap = mapOf(inRange);
          const outRangeMap = mapOf(outRange);
          const inToEndMap = mapOf(inToEnd);
          const outToEndMap = mapOf(outToEnd);
          const qLower = q.toLowerCase();
          const rows = barangRows
            .filter((b) => b.aktif)
            .filter((b) => !qLower || `${b.kodeBarang} ${b.namaBarang}`.toLowerCase().includes(qLower))
            .map((b) => ({
              kodeBarang: b.kodeBarang,
              namaBarang: b.namaBarang,
              satuan: b.satuan,
              masuk: inRangeMap.get(b.kodeBarang) || 0,
              keluar: outRangeMap.get(b.kodeBarang) || 0,
              saldoAkhir: toNum(b.stokAwal) + (inToEndMap.get(b.kodeBarang) || 0) - (outToEndMap.get(b.kodeBarang) || 0),
            }))
            .sort((a, b) => String(a.namaBarang || '').localeCompare(String(b.namaBarang || '')));
          const summary = {
            totalSku: rows.length,
            totalMasuk: rows.reduce((acc, r) => acc + r.masuk, 0),
            totalKeluar: rows.reduce((acc, r) => acc + r.keluar, 0),
            totalSaldoAkhir: rows.reduce((acc, r) => acc + r.saldoAkhir, 0),
          };
          return NextResponse.json({ ok: true, entity, report, filters: baseFilters, rows: rows.slice(0, limit), summary });
        }

        case 'kartu_stok': {
          const kodeBarang = kodeBarangParam || q;
          if (!kodeBarang) {
            return NextResponse.json({
              ok: true,
              entity,
              report,
              filters: baseFilters,
              rows: [],
              summary: { kodeBarang: '', namaBarang: '', saldoAwal: 0, totalMasuk: 0, totalKeluar: 0, saldoAkhir: 0 },
              message: 'Pilih atau masukkan kode barang',
            });
          }

          const skuRows = await db
            .select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang, stokAwal: masterBarang.stokAwal })
            .from(masterBarang)
            .where(eq(masterBarang.kodeBarang, kodeBarang))
            .limit(1);
          const sku = skuRows[0];
          if (!sku) return NextResponse.json({ ok: false, error: `SKU ${kodeBarang} tidak ditemukan.` }, { status: 404 });

          const rangeIn = dateConds(inboundLog.tanggal);
          const rangeOut = dateConds(outboundLog.tanggalOrder);
          const beforeIn = start ? [lt(inboundLog.tanggal, start)] : [sql`false`];
          const beforeOut = start ? [lt(outboundLog.tanggalOrder, start)] : [sql`false`];

          const [inBeforeRows, outBeforeRows, inboundRows, outboundRows, opnameAdjRows] = await Promise.all([
            db.select({ total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` }).from(inboundLog).where(and(eq(inboundLog.kodeBarang, kodeBarang), INBOUND_ACCEPTED_SQL, ...beforeIn)),
            db.select({ total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog).where(and(eq(outboundLog.kodeBarang, kodeBarang), OUTBOUND_DEDUCTED_SQL, ...beforeOut)),
            db.select({ id: inboundLog.id, tanggal: inboundLog.tanggal, noDokumen: inboundLog.noDokumen, supplier: inboundLog.supplier, qty: inboundLog.qtyLolosQc, catatan: inboundLog.catatan }).from(inboundLog).where(and(eq(inboundLog.kodeBarang, kodeBarang), INBOUND_ACCEPTED_SQL, ...rangeIn)).orderBy(asc(inboundLog.tanggal), asc(inboundLog.id)),
            db.select({ id: outboundLog.id, tanggal: outboundLog.tanggalOrder, noDo: outboundLog.noDo, namaOutlet: outboundLog.namaOutlet, kodeOutlet: outboundLog.kodeOutlet, qty: outboundLog.qty }).from(outboundLog).where(and(eq(outboundLog.kodeBarang, kodeBarang), OUTBOUND_DEDUCTED_SQL, ...rangeOut)).orderBy(asc(outboundLog.tanggalOrder), asc(outboundLog.id)),
            db.select({ id: stockOpname.id, tanggal: stockOpname.tanggalSo, selisih: stockOpname.selisih, alasanSelisih: stockOpname.alasanSelisih }).from(stockOpname).where(and(eq(stockOpname.kodeBarang, kodeBarang), sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'`, ...(end ? [lte(stockOpname.tanggalSo, end)] : []))).orderBy(asc(stockOpname.tanggalSo), asc(stockOpname.id)),
          ]);

          const opnameBefore = opnameAdjRows.filter((r) => (start ? r.tanggal < start : false)).reduce((acc, r) => acc + toNum(r.selisih), 0);
          const saldoAwal = toNum(sku.stokAwal) + toNum(inBeforeRows[0]?.total) - toNum(outBeforeRows[0]?.total) + opnameBefore;

          type KartuEvent = { tanggal: string; tipe: 'INBOUND' | 'OUTBOUND' | 'PENYESUAIAN'; refId: number; referensi: string; keterangan: string; masuk: number; keluar: number };
          const events: KartuEvent[] = [];
          for (const r of inboundRows) {
            events.push({
              tanggal: r.tanggal,
              tipe: 'INBOUND',
              refId: r.id,
              referensi: r.noDokumen,
              keterangan: r.supplier ? `Supplier: ${r.supplier}` : (r.catatan || 'Penerimaan barang'),
              masuk: toNum(r.qty),
              keluar: 0,
            });
          }
          for (const r of outboundRows) {
            events.push({
              tanggal: r.tanggal,
              tipe: 'OUTBOUND',
              refId: r.id,
              referensi: r.noDo,
              keterangan: `Outlet: ${r.namaOutlet || r.kodeOutlet || '-'}`,
              masuk: 0,
              keluar: toNum(r.qty),
            });
          }
          for (const r of opnameAdjRows) {
            if (start && r.tanggal < start) continue;
            if (end && r.tanggal > end) continue;
            const selisih = toNum(r.selisih);
            if (selisih === 0) continue;
            events.push({
              tanggal: r.tanggal,
              tipe: 'PENYESUAIAN',
              refId: r.id,
              referensi: `Opname #${r.id}`,
              keterangan: r.alasanSelisih || 'Penyesuaian stock opname (APPROVED)',
              masuk: selisih > 0 ? selisih : 0,
              keluar: selisih < 0 ? -selisih : 0,
            });
          }
          events.sort((a, b) => {
            const rank = (t: string) => (t === 'INBOUND' ? 0 : t === 'PENYESUAIAN' ? 1 : 2);
            return a.tanggal.localeCompare(b.tanggal) || rank(a.tipe) - rank(b.tipe) || a.refId - b.refId;
          });

          let running = saldoAwal;
          let totalMasuk = 0;
          let totalKeluar = 0;
          const allRows = events.map((e) => {
            running += e.masuk - e.keluar;
            totalMasuk += e.masuk;
            totalKeluar += e.keluar;
            return { tanggal: e.tanggal, tipe: e.tipe, referensi: e.referensi, keterangan: e.keterangan, masuk: e.masuk, keluar: e.keluar, saldo: running };
          });

          return NextResponse.json({
            ok: true,
            entity,
            report,
            filters: { ...baseFilters, kodeBarang },
            rows: allRows.slice(0, limit),
            summary: {
              kodeBarang: sku.kodeBarang,
              namaBarang: sku.namaBarang,
              saldoAwal,
              totalMasuk,
              totalKeluar,
              saldoAkhir: saldoAwal + totalMasuk - totalKeluar,
            },
          });
        }

        case 'rincian_stok': {
          const [barangRows, inBefore, outBefore, inRange, outRange, inToEnd, outToEnd, opnameAdj, fifoInboundRows, fifoOutboundRows] = await Promise.all([
            db.select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang, satuan: masterBarang.satuan, hppSatuan: masterBarang.hppSatuan, stokAwal: masterBarang.stokAwal, aktif: masterBarang.aktif }).from(masterBarang),
            db.select({ kodeBarang: inboundLog.kodeBarang, total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` }).from(inboundLog).where(and(INBOUND_ACCEPTED_SQL, ...(start ? [lt(inboundLog.tanggal, start)] : [sql`false`]))).groupBy(inboundLog.kodeBarang),
            db.select({ kodeBarang: outboundLog.kodeBarang, total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog).where(and(OUTBOUND_DEDUCTED_SQL, ...(start ? [lt(outboundLog.tanggalOrder, start)] : [sql`false`]))).groupBy(outboundLog.kodeBarang),
            db.select({ kodeBarang: inboundLog.kodeBarang, total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` }).from(inboundLog).where(and(INBOUND_ACCEPTED_SQL, ...dateConds(inboundLog.tanggal))).groupBy(inboundLog.kodeBarang),
            db.select({ kodeBarang: outboundLog.kodeBarang, total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog).where(and(OUTBOUND_DEDUCTED_SQL, ...dateConds(outboundLog.tanggalOrder))).groupBy(outboundLog.kodeBarang),
            db.select({ kodeBarang: inboundLog.kodeBarang, total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` }).from(inboundLog).where(and(INBOUND_ACCEPTED_SQL, ...(end ? [lte(inboundLog.tanggal, end)] : []))).groupBy(inboundLog.kodeBarang),
            db.select({ kodeBarang: outboundLog.kodeBarang, total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog).where(and(OUTBOUND_DEDUCTED_SQL, ...(end ? [lte(outboundLog.tanggalOrder, end)] : []))).groupBy(outboundLog.kodeBarang),
            db.select({ kodeBarang: stockOpname.kodeBarang, total: sql<string>`coalesce(sum(${stockOpname.selisih}), 0)` }).from(stockOpname).where(and(sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'`, ...(end ? [lte(stockOpname.tanggalSo, end)] : []))).groupBy(stockOpname.kodeBarang),
            db.select({ kodeBarang: inboundLog.kodeBarang, id: inboundLog.id, tanggal: inboundLog.tanggal, noDokumen: inboundLog.noDokumen, qtyLolosQc: inboundLog.qtyLolosQc, hargaSatuan: inboundLog.hargaSatuan }).from(inboundLog).where(and(INBOUND_ACCEPTED_SQL, lte(inboundLog.tanggal, cutoff))).orderBy(asc(inboundLog.tanggal), asc(inboundLog.id)),
            db.select({ kodeBarang: outboundLog.kodeBarang, id: outboundLog.id, tanggal: outboundLog.tanggalOrder, qty: outboundLog.qty }).from(outboundLog).where(and(OUTBOUND_DEDUCTED_SQL, lte(outboundLog.tanggalOrder, cutoff))).orderBy(asc(outboundLog.tanggalOrder), asc(outboundLog.id)),
          ]);

          const mapOf = (arr: Array<{ kodeBarang: string; total: string }>) => new Map(arr.map((r) => [r.kodeBarang, toNum(r.total)]));
          const inBeforeMap = mapOf(inBefore);
          const outBeforeMap = mapOf(outBefore);
          const inRangeMap = mapOf(inRange);
          const outRangeMap = mapOf(outRange);
          const inToEndMap = mapOf(inToEnd);
          const outToEndMap = mapOf(outToEnd);
          const opnameAdjMap = mapOf(opnameAdj);

          const fifoInboundBySku = new Map<string, Array<{ id: number; tanggal: string; noDokumen: string; qtyLolosQc: number; hargaSatuan: number }>>();
          for (const r of fifoInboundRows) {
            const arr = fifoInboundBySku.get(r.kodeBarang) ?? [];
            arr.push({ id: r.id, tanggal: r.tanggal, noDokumen: r.noDokumen, qtyLolosQc: toNum(r.qtyLolosQc), hargaSatuan: toNum(r.hargaSatuan) });
            fifoInboundBySku.set(r.kodeBarang, arr);
          }
          const fifoOutboundBySku = new Map<string, Array<{ id: number; tanggal: string; qty: number }>>();
          for (const r of fifoOutboundRows) {
            const arr = fifoOutboundBySku.get(r.kodeBarang) ?? [];
            arr.push({ id: r.id, tanggal: r.tanggal, qty: toNum(r.qty) });
            fifoOutboundBySku.set(r.kodeBarang, arr);
          }

          const qLower = q.toLowerCase();
          const rows = barangRows
            .filter((b) => b.aktif)
            .filter((b) => !qLower || `${b.kodeBarang} ${b.namaBarang}`.toLowerCase().includes(qLower))
            .map((b) => {
              const fifo = computeFifoLayers({
                stokAwal: toNum(b.stokAwal),
                fallbackHpp: toNum(b.hppSatuan),
                inboundLots: fifoInboundBySku.get(b.kodeBarang) || [],
                outboundEvents: fifoOutboundBySku.get(b.kodeBarang) || [],
              });
              const stokAwal = toNum(b.stokAwal);
              const penyesuaianOpname = opnameAdjMap.get(b.kodeBarang) || 0;
              return {
                kodeBarang: b.kodeBarang,
                namaBarang: b.namaBarang,
                satuan: b.satuan,
                saldoAwal: stokAwal + (inBeforeMap.get(b.kodeBarang) || 0) - (outBeforeMap.get(b.kodeBarang) || 0),
                masuk: inRangeMap.get(b.kodeBarang) || 0,
                keluar: outRangeMap.get(b.kodeBarang) || 0,
                saldoAkhir: stokAwal + (inToEndMap.get(b.kodeBarang) || 0) - (outToEndMap.get(b.kodeBarang) || 0) + penyesuaianOpname,
                penyesuaianOpname,
                nilaiFifo: fifo.totalNilaiSisaFifo,
                rataRataBiaya: fifo.avgCostFifo,
              };
            })
            .sort((a, b) => String(a.namaBarang || '').localeCompare(String(b.namaBarang || '')));

          const summary = {
            totalSku: rows.length,
            totalSaldoAwal: rows.reduce((acc, r) => acc + r.saldoAwal, 0),
            totalMasuk: rows.reduce((acc, r) => acc + r.masuk, 0),
            totalKeluar: rows.reduce((acc, r) => acc + r.keluar, 0),
            totalSaldoAkhir: rows.reduce((acc, r) => acc + r.saldoAkhir, 0),
            totalNilaiFifo: rows.reduce((acc, r) => acc + r.nilaiFifo, 0),
            totalPenyesuaianOpname: rows.reduce((acc, r) => acc + r.penyesuaianOpname, 0),
          };
          return NextResponse.json({ ok: true, entity, report, filters: baseFilters, rows: rows.slice(0, limit), summary });
        }

        case 'inbound_list': {
          const conds = [...dateConds(inboundLog.tanggal)];
          if (statusFilter) conds.push(eq(inboundLog.statusQc, statusFilter));
          if (q) conds.push(or(ilike(inboundLog.noDokumen, like), ilike(inboundLog.kodeBarang, like), ilike(inboundLog.namaBarang, like), ilike(inboundLog.pic, like))!);
          const [rows, agg] = await Promise.all([
            db.select({ id: inboundLog.id, tanggal: inboundLog.tanggal, noSj: inboundLog.noDokumen, kodeBarang: inboundLog.kodeBarang, namaBarang: inboundLog.namaBarang, qty: inboundLog.qtyLolosQc, statusQc: inboundLog.statusQc, pic: inboundLog.pic }).from(inboundLog).where(conds.length ? and(...conds) : undefined).orderBy(desc(inboundLog.tanggal), desc(inboundLog.id)).limit(limit),
            db.select({
              total: sql<number>`count(*)::int`,
              pendingQc: sql<number>`(count(*) filter (where upper(trim(${inboundLog.statusQc})) = 'PENDING_QC'))::int`,
              passed: sql<number>`(count(*) filter (where upper(trim(${inboundLog.statusQc})) = 'PASSED'))::int`,
              rejected: sql<number>`(count(*) filter (where upper(trim(${inboundLog.statusQc})) = 'REJECTED'))::int`,
              totalQty: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)`,
            }).from(inboundLog).where(whereOf(dateConds(inboundLog.tanggal))),
          ]);
          return NextResponse.json({
            ok: true,
            entity,
            report,
            filters: baseFilters,
            rows: rows.map((r) => ({ ...r, qty: toNum(r.qty) })),
            summary: {
              total: toNum(agg[0]?.total),
              pendingQc: toNum(agg[0]?.pendingQc),
              passed: toNum(agg[0]?.passed),
              rejected: toNum(agg[0]?.rejected),
              totalQty: toNum(agg[0]?.totalQty),
            },
          });
        }

        case 'outbound_do': {
          const conds = [...dateConds(outboundLog.tanggalOrder)];
          if (statusFilter) conds.push(eq(outboundLog.status, statusFilter));
          if (ekspedisiParam) conds.push(ilike(outboundLog.ekspedisi, `%${ekspedisiParam}%`));
          if (outletParam) conds.push(or(ilike(outboundLog.namaOutlet, `%${outletParam}%`), ilike(outboundLog.kodeOutlet, `%${outletParam}%`))!);
          if (q) conds.push(or(ilike(outboundLog.noDo, like), ilike(outboundLog.namaOutlet, like), ilike(outboundLog.kodeOutlet, like), ilike(outboundLog.kodeBarang, like), ilike(outboundLog.namaBarang, like))!);
          const where = conds.length ? and(...conds) : undefined;
          const [rows, agg] = await Promise.all([
            db.select({
              noDo: outboundLog.noDo,
              tanggalOrder: sql<string>`max(${outboundLog.tanggalOrder})`,
              outlet: sql<string>`max(coalesce(${outboundLog.namaOutlet}, ${outboundLog.kodeOutlet}))`,
              ekspedisi: sql<string | null>`max(${outboundLog.ekspedisi})`,
              jumlahSku: sql<number>`count(distinct ${outboundLog.kodeBarang})::int`,
              totalQty: sql<string>`coalesce(sum(${outboundLog.qty}), 0)`,
              status: sql<string>`max(${outboundLog.status})`,
              selisihHari: sql<number | null>`max(${outboundLog.selisihHari})`,
            }).from(outboundLog).where(where).groupBy(outboundLog.noDo).orderBy(sql`max(${outboundLog.tanggalOrder}) desc`, desc(outboundLog.noDo)).limit(limit),
            db.select({ totalDo: sql<number>`count(distinct ${outboundLog.noDo})::int`, totalQty: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog).where(where),
          ]);
          return NextResponse.json({
            ok: true,
            entity,
            report,
            filters: baseFilters,
            rows: rows.map((r) => ({ ...r, totalQty: toNum(r.totalQty) })),
            summary: { totalDo: toNum(agg[0]?.totalDo), totalQty: toNum(agg[0]?.totalQty) },
          });
        }

        case 'outbound_otd': {
          const conds = [...dateConds(outboundLog.tanggalOrder), sql`upper(trim(${outboundLog.status})) = 'DELIVERED'`];
          if (outletParam) conds.push(or(ilike(outboundLog.namaOutlet, `%${outletParam}%`), ilike(outboundLog.kodeOutlet, `%${outletParam}%`))!);
          if (q) conds.push(or(ilike(outboundLog.namaOutlet, like), ilike(outboundLog.kodeOutlet, like))!);
          const doGroups = db.select({
            noDo: outboundLog.noDo,
            outlet: sql<string>`max(coalesce(${outboundLog.namaOutlet}, ${outboundLog.kodeOutlet}))`.as('outlet'),
            maxSelisih: sql<number | null>`max(${outboundLog.selisihHari})`.as('max_selisih'),
          }).from(outboundLog).where(and(...conds)).groupBy(outboundLog.noDo).as('otd_do_group');
          const [rows, agg] = await Promise.all([
            db.select({
              outlet: doGroups.outlet,
              totalDo: sql<number>`count(*)::int`,
              onTime: sql<number>`(count(*) filter (where ${doGroups.maxSelisih} <= 0))::int`,
              delay: sql<number>`(count(*) filter (where ${doGroups.maxSelisih} > 0))::int`,
            }).from(doGroups).groupBy(doGroups.outlet).orderBy(sql`count(*) desc`).limit(limit),
            db.select({
              totalDo: sql<number>`count(*)::int`,
              onTime: sql<number>`(count(*) filter (where ${doGroups.maxSelisih} <= 0))::int`,
              delay: sql<number>`(count(*) filter (where ${doGroups.maxSelisih} > 0))::int`,
            }).from(doGroups),
          ]);
          const mapped = rows.map((r) => ({ ...r, otdPercent: r.onTime + r.delay > 0 ? Math.round((r.onTime / (r.onTime + r.delay)) * 100) : 0 }));
          const summary = {
            totalOutlet: mapped.length,
            totalDo: toNum(agg[0]?.totalDo),
            onTime: toNum(agg[0]?.onTime),
            delay: toNum(agg[0]?.delay),
            otdPercent: toNum(agg[0]?.onTime) + toNum(agg[0]?.delay) > 0 ? Math.round((toNum(agg[0]?.onTime) / (toNum(agg[0]?.onTime) + toNum(agg[0]?.delay))) * 100) : 0,
          };
          return NextResponse.json({ ok: true, entity, report, filters: baseFilters, rows: mapped, summary });
        }

        case 'opname_list': {
          const conds = [...opnameFilterConds()];
          if (statusFilter) conds.push(eq(stockOpname.statusRekonsiliasi, statusFilter));
          if (q) conds.push(or(ilike(stockOpname.kodeBarang, like), ilike(stockOpname.namaBarang, like), ilike(stockOpname.pic, like), ilike(stockOpname.picDiscrep, like), ilike(stockOpname.picApprove, like))!);
          const [rows, agg] = await Promise.all([
            db.select({ periode: stockOpname.periode, tanggalSo: stockOpname.tanggalSo, kodeBarang: stockOpname.kodeBarang, namaBarang: stockOpname.namaBarang, stokSistem: stockOpname.stokSistem, stokFisik: stockOpname.stokFisik, selisih: stockOpname.selisih, statusRekonsiliasi: stockOpname.statusRekonsiliasi, alasanSelisih: stockOpname.alasanSelisih, pic: stockOpname.pic, picDiscrep: stockOpname.picDiscrep, picApprove: stockOpname.picApprove }).from(stockOpname).where(conds.length ? and(...conds) : undefined).orderBy(desc(stockOpname.tanggalSo), desc(stockOpname.id)).limit(limit),
            db.select({
              total: sql<number>`count(*)::int`,
              open: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) in ('OPEN', 'PENDING')))::int`,
              approved: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'))::int`,
              cancelled: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'CANCELLED'))::int`,
              totalSelisihApproved: sql<string>`coalesce(sum(${stockOpname.selisih}) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'), 0)`,
            }).from(stockOpname).where(whereOf(opnameFilterConds())),
          ]);
          const canViewOpname = canViewOpnameResults(session.role);
          return NextResponse.json({
            ok: true,
            entity,
            report,
            filters: baseFilters,
            rows: rows.map((r) => ({
              ...r,
              stokSistem: canViewOpname ? toNum(r.stokSistem) : null,
              stokFisik: toNum(r.stokFisik),
              selisih: canViewOpname ? toNum(r.selisih) : null,
              alasanSelisih: canViewOpname ? (r.alasanSelisih || '') : null,
              picDiscrep: r.picDiscrep || '',
              picApprove: r.picApprove || '',
            })),
            summary: {
              total: toNum(agg[0]?.total),
              open: toNum(agg[0]?.open),
              approved: toNum(agg[0]?.approved),
              cancelled: toNum(agg[0]?.cancelled),
              totalSelisihApproved: canViewOpname ? toNum(agg[0]?.totalSelisihApproved) : null,
            },
          });
        }

        case 'opname_discrep': {
          const discrepWhere = and(
            or(
              sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'DISCREPANCY'`,
              sql`${stockOpname.picDiscrep} is not null`,
              and(sql`upper(trim(${stockOpname.statusRekonsiliasi})) <> 'OPEN'`, sql`${stockOpname.selisih} <> 0`)
            )!,
            sql`upper(trim(${stockOpname.statusRekonsiliasi})) not in ('CANCELLED', 'REJECTED')`
          )!;
          const conds = [...opnameFilterConds(), discrepWhere];
          if (q) conds.push(or(ilike(stockOpname.kodeBarang, like), ilike(stockOpname.namaBarang, like), ilike(stockOpname.pic, like), ilike(stockOpname.picDiscrep, like), ilike(stockOpname.picApprove, like))!);
          const [rows, agg] = await Promise.all([
            db.select({ periode: stockOpname.periode, tanggalSo: stockOpname.tanggalSo, kodeBarang: stockOpname.kodeBarang, namaBarang: stockOpname.namaBarang, stokSistem: stockOpname.stokSistem, stokFisik: stockOpname.stokFisik, selisih: stockOpname.selisih, statusRekonsiliasi: stockOpname.statusRekonsiliasi, alasanSelisih: stockOpname.alasanSelisih, pic: stockOpname.pic, picDiscrep: stockOpname.picDiscrep, picApprove: stockOpname.picApprove }).from(stockOpname).where(conds.length ? and(...conds) : undefined).orderBy(desc(stockOpname.tanggalSo), desc(stockOpname.id)).limit(limit),
            db.select({
              total: sql<number>`count(*)::int`,
              discrep: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'DISCREPANCY'))::int`,
              recountPending: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'PENDING' and ${stockOpname.picDiscrep} is not null))::int`,
            }).from(stockOpname).where(whereOf([...opnameFilterConds(), discrepWhere])),
          ]);
          const canViewOpname = canViewOpnameResults(session.role);
          return NextResponse.json({
            ok: true,
            entity,
            report,
            filters: baseFilters,
            rows: rows.map((r) => ({
              tanggalSo: r.tanggalSo,
              periode: r.periode,
              kodeBarang: r.kodeBarang,
              namaBarang: r.namaBarang,
              statusRekonsiliasi: r.statusRekonsiliasi,
              picAwal: r.pic || '',
              picDiscrep: r.picDiscrep || '',
              picApprove: r.picApprove || '',
              stokFisik: toNum(r.stokFisik),
              stokSistem: canViewOpname ? toNum(r.stokSistem) : null,
              selisih: canViewOpname ? toNum(r.selisih) : null,
              alasanSelisih: canViewOpname ? (r.alasanSelisih || '') : null,
            })),
            summary: {
              total: toNum(agg[0]?.total),
              discrep: toNum(agg[0]?.discrep),
              recountPending: toNum(agg[0]?.recountPending),
            },
          });
        }

        case 'procurement_list': {
          const conds = [...dateConds(pengajuanOrder.tanggalPengajuan)];
          if (statusFilter) conds.push(eq(pengajuanOrder.status, statusFilter));
          if (q) conds.push(or(ilike(pengajuanOrder.noPoSupplier, like), ilike(pengajuanOrder.supplier, like), ilike(pengajuanOrder.perihal, like))!);
          const [rows, agg] = await Promise.all([
            db.select({ id: pengajuanOrder.id, noPoSupplier: pengajuanOrder.noPoSupplier, tanggalPengajuan: pengajuanOrder.tanggalPengajuan, supplier: pengajuanOrder.supplier, perihal: pengajuanOrder.perihal, status: pengajuanOrder.status, jenisDokumen: pengajuanOrder.jenisDokumen, qtyOrder: pengajuanOrder.qtyOrder, hargaSatuan: pengajuanOrder.hargaSatuan, totalNilai: pengajuanOrder.totalNilai, approvedBy: pengajuanOrder.approvedBy, approvedAt: pengajuanOrder.approvedAt, catatan: pengajuanOrder.catatan }).from(pengajuanOrder).where(conds.length ? and(...conds) : undefined).orderBy(desc(pengajuanOrder.tanggalPengajuan), desc(pengajuanOrder.id)).limit(limit),
            db.select({
              total: sql<number>`count(*)::int`,
              pending: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) = 'PENDING_APPROVAL'))::int`,
              approved: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) = 'APPROVED'))::int`,
              ordered: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) in ('ON_PROGRESS', 'PARTIAL')))::int`,
              received: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) = 'COMPLETED'))::int`,
              rejected: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) = 'REJECTED'))::int`,
            }).from(pengajuanOrder).where(whereOf(dateConds(pengajuanOrder.tanggalPengajuan))),
          ]);
          return NextResponse.json({
            ok: true,
            entity,
            report,
            filters: baseFilters,
            rows: rows.map((r) => ({ ...r, qtyOrder: toNum(r.qtyOrder), hargaSatuan: toNum(r.hargaSatuan), totalNilai: toNum(r.totalNilai), approvedAt: r.approvedAt ? new Date(r.approvedAt).toISOString() : null })),
            summary: {
              total: toNum(agg[0]?.total),
              pending: toNum(agg[0]?.pending),
              approved: toNum(agg[0]?.approved),
              ordered: toNum(agg[0]?.ordered),
              received: toNum(agg[0]?.received),
              rejected: toNum(agg[0]?.rejected),
            },
          });
        }

        case 'fat_buku_besar': {
          if (!canAccessFat(session.role)) {
            return NextResponse.json({ ok: false, error: 'Akses ditolak. Laporan FAT hanya untuk role FAT.' }, { status: 403 });
          }
          let account: { id: number; code: string; name: string; normalBalance: string } | null = null;
          if (accountIdParam) {
            const accRows = await db.select({ id: fatAccounts.id, code: fatAccounts.code, name: fatAccounts.name, normalBalance: fatAccounts.normalBalance }).from(fatAccounts).where(eq(fatAccounts.id, Number(accountIdParam))).limit(1);
            account = accRows[0] ?? null;
          } else if (kodeAkunParam) {
            const accRows = await db.select({ id: fatAccounts.id, code: fatAccounts.code, name: fatAccounts.name, normalBalance: fatAccounts.normalBalance }).from(fatAccounts).where(eq(fatAccounts.code, kodeAkunParam)).limit(1);
            account = accRows[0] ?? null;
          }
          if (!account) {
            return NextResponse.json({ ok: true, entity, report, filters: baseFilters, rows: [], summary: {}, message: 'Pilih akun' });
          }

          const fatDate = dateConds(fatJournalEntries.date);
          const openingRows = start
            ? await db
                .select({ total: sql<string>`coalesce(sum(${fatJournalLines.debit} - ${fatJournalLines.credit}), 0)` })
                .from(fatJournalLines)
                .innerJoin(fatJournalEntries, eq(fatJournalLines.journalId, fatJournalEntries.id))
                .where(and(eq(fatJournalEntries.status, 'POSTED'), eq(fatJournalLines.accountId, account.id), lt(fatJournalEntries.date, start)))
            : [];

          const mutRows = await db
            .select({
              date: fatJournalEntries.date,
              journalNo: fatJournalEntries.journalNo,
              description: fatJournalEntries.description,
              memo: fatJournalLines.memo,
              debit: fatJournalLines.debit,
              credit: fatJournalLines.credit,
            })
            .from(fatJournalLines)
            .innerJoin(fatJournalEntries, eq(fatJournalLines.journalId, fatJournalEntries.id))
            .where(and(eq(fatJournalEntries.status, 'POSTED'), eq(fatJournalLines.accountId, account.id), ...fatDate))
            .orderBy(asc(fatJournalEntries.date), asc(fatJournalEntries.id), asc(fatJournalLines.id))
            .limit(limit);

          const saldoAwal = toNum(openingRows[0]?.total);
          let running = saldoAwal;
          let totalDebit = 0;
          let totalCredit = 0;
          const rows = mutRows.map((r) => {
            const debit = toNum(r.debit);
            const credit = toNum(r.credit);
            running += debit - credit;
            totalDebit += debit;
            totalCredit += credit;
            return { tanggal: r.date, journalNo: r.journalNo, keterangan: r.description, memo: r.memo, debit, credit, saldo: running };
          });

          return NextResponse.json({ ok: true, entity, report, filters: baseFilters, account, rows, summary: { saldoAwal, totalDebit, totalCredit, saldoAkhir: running } });
        }

        case 'fat_neraca_saldo': {
          if (!canAccessFat(session.role)) {
            return NextResponse.json({ ok: false, error: 'Akses ditolak. Laporan FAT hanya untuk role FAT.' }, { status: 403 });
          }
          const postedScope = end
            ? sql`${fatJournalEntries.status} = 'POSTED' and ${fatJournalEntries.date} <= ${end}`
            : sql`${fatJournalEntries.status} = 'POSTED'`;

          const rows = await db
            .select({
              accountId: fatAccounts.id,
              kodeAkun: fatAccounts.code,
              namaAkun: fatAccounts.name,
              kategori: fatAccounts.category,
              normalBalance: fatAccounts.normalBalance,
              debit: sql<string>`coalesce(sum(${fatJournalLines.debit}) filter (where ${postedScope}), 0)`,
              credit: sql<string>`coalesce(sum(${fatJournalLines.credit}) filter (where ${postedScope}), 0)`,
            })
            .from(fatAccounts)
            .leftJoin(fatJournalLines, eq(fatJournalLines.accountId, fatAccounts.id))
            .leftJoin(fatJournalEntries, eq(fatJournalLines.journalId, fatJournalEntries.id))
            .where(eq(fatAccounts.isActive, true))
            .groupBy(fatAccounts.id, fatAccounts.code, fatAccounts.name, fatAccounts.category, fatAccounts.normalBalance)
            .orderBy(asc(fatAccounts.code));

          const mapped = rows.map((r) => ({ ...r, debit: toNum(r.debit), credit: toNum(r.credit), saldo: toNum(r.debit) - toNum(r.credit) }));
          return NextResponse.json({
            ok: true,
            entity,
            report,
            filters: baseFilters,
            rows: mapped,
            summary: {
              totalDebit: mapped.reduce((a, r) => a + r.debit, 0),
              totalCredit: mapped.reduce((a, r) => a + r.credit, 0),
              totalSaldo: mapped.reduce((a, r) => a + r.saldo, 0),
            },
          });
        }

        case 'fat_laba_rugi': {
          if (!canAccessFat(session.role)) {
            return NextResponse.json({ ok: false, error: 'Akses ditolak. Laporan FAT hanya untuk role FAT.' }, { status: 403 });
          }
          const fatDate = dateConds(fatJournalEntries.date);
          const rowsRaw = await db
            .select({
              accountId: fatAccounts.id,
              kodeAkun: fatAccounts.code,
              namaAkun: fatAccounts.name,
              kategori: fatAccounts.category,
              normalBalance: fatAccounts.normalBalance,
              debit: sql<string>`coalesce(sum(${fatJournalLines.debit}), 0)`,
              credit: sql<string>`coalesce(sum(${fatJournalLines.credit}), 0)`,
            })
            .from(fatJournalLines)
            .innerJoin(fatJournalEntries, eq(fatJournalLines.journalId, fatJournalEntries.id))
            .innerJoin(fatAccounts, eq(fatJournalLines.accountId, fatAccounts.id))
            .where(and(
              eq(fatJournalEntries.status, 'POSTED'),
              sql`upper(trim(${fatAccounts.category})) in ('REVENUE', 'COGS', 'EXPENSE')`,
              ...fatDate
            ))
            .groupBy(fatAccounts.id, fatAccounts.code, fatAccounts.name, fatAccounts.category, fatAccounts.normalBalance)
            .orderBy(asc(fatAccounts.code));

          const rows = rowsRaw.map((r) => {
            const debit = toNum(r.debit);
            const credit = toNum(r.credit);
            const kategori = String(r.kategori || '').toUpperCase();
            // Kontribusi natural: revenue = kredit - debit (kontra mengurangi), COGS/expense = debit - kredit.
            const amount = kategori === 'REVENUE' ? credit - debit : debit - credit;
            return { ...r, debit, credit, amount };
          });
          const totalRevenue = rows.filter((r) => r.kategori === 'REVENUE').reduce((a, r) => a + r.amount, 0);
          const totalCogs = rows.filter((r) => r.kategori === 'COGS').reduce((a, r) => a + r.amount, 0);
          const totalExpense = rows.filter((r) => r.kategori === 'EXPENSE').reduce((a, r) => a + r.amount, 0);
          const grossProfit = totalRevenue - totalCogs;
          const netIncome = grossProfit - totalExpense;

          return NextResponse.json({
            ok: true,
            entity,
            report,
            filters: baseFilters,
            rows,
            summary: { totalRevenue, totalCogs, grossProfit, totalExpense, netIncome },
          });
        }

        case 'fat_neraca': {
          if (!canAccessFat(session.role)) {
            return NextResponse.json({ ok: false, error: 'Akses ditolak. Laporan FAT hanya untuk role FAT.' }, { status: 403 });
          }
          const toEnd = end ? [lte(fatJournalEntries.date, end)] : [];
          const rowsRaw = await db
            .select({
              accountId: fatAccounts.id,
              kodeAkun: fatAccounts.code,
              namaAkun: fatAccounts.name,
              kategori: fatAccounts.category,
              normalBalance: fatAccounts.normalBalance,
              debit: sql<string>`coalesce(sum(${fatJournalLines.debit}), 0)`,
              credit: sql<string>`coalesce(sum(${fatJournalLines.credit}), 0)`,
            })
            .from(fatJournalLines)
            .innerJoin(fatJournalEntries, eq(fatJournalLines.journalId, fatJournalEntries.id))
            .innerJoin(fatAccounts, eq(fatJournalLines.accountId, fatAccounts.id))
            .where(and(eq(fatJournalEntries.status, 'POSTED'), ...toEnd))
            .groupBy(fatAccounts.id, fatAccounts.code, fatAccounts.name, fatAccounts.category, fatAccounts.normalBalance)
            .orderBy(asc(fatAccounts.code));

          const allRows = rowsRaw.map((r) => {
            const debit = toNum(r.debit);
            const credit = toNum(r.credit);
            const normal = String(r.normalBalance || '').toUpperCase();
            const kategori = String(r.kategori || '').toUpperCase();
            const amount = normal === 'CREDIT' ? credit - debit : debit - credit;
            return { ...r, kategori, debit, credit, amount };
          });

          const rows = allRows.filter((r) => ['ASSET', 'LIABILITY', 'EQUITY'].includes(r.kategori));
          const totalAssetAccounts = rows.filter((r) => r.kategori === 'ASSET').reduce((a, r) => a + r.amount, 0);
          const totalLiability = rows.filter((r) => r.kategori === 'LIABILITY').reduce((a, r) => a + r.amount, 0);
          const totalEquityAccounts = rows.filter((r) => r.kategori === 'EQUITY').reduce((a, r) => a + r.amount, 0);

          const totalRevenue = allRows.filter((r) => r.kategori === 'REVENUE').reduce((a, r) => a + (r.credit - r.debit), 0);
          const totalCogs = allRows.filter((r) => r.kategori === 'COGS').reduce((a, r) => a + (r.debit - r.credit), 0);
          const totalExpense = allRows.filter((r) => r.kategori === 'EXPENSE').reduce((a, r) => a + (r.debit - r.credit), 0);
          const netIncome = totalRevenue - totalCogs - totalExpense;

          // Laba/rugi berjalan masuk ke Ekuitas agar neraca seimbang.
          rows.push({ accountId: 0, kodeAkun: '3-9999', namaAkun: 'Laba/Rugi Berjalan', kategori: 'EQUITY', normalBalance: 'CREDIT', debit: 0, credit: 0, amount: netIncome });

          const totalAsset = totalAssetAccounts;
          const totalEquity = totalEquityAccounts + netIncome;
          const isBalanced = Math.abs(totalAsset - (totalLiability + totalEquity)) < 0.5 ? 1 : 0;

          return NextResponse.json({
            ok: true,
            entity,
            report,
            filters: baseFilters,
            rows,
            summary: { totalAsset, totalLiability, totalEquity, netIncome, isBalanced },
          });
        }

        case 'fat_aging_ar':
        case 'fat_aging_ap': {
          if (!canAccessFat(session.role)) {
            return NextResponse.json({ ok: false, error: 'Akses ditolak. Laporan FAT hanya untuk role FAT.' }, { status: 403 });
          }
          const invoiceType = report === 'fat_aging_ar' ? 'AR' : 'AP';
          const asOfRaw = (searchParams.get('asOf') || '').trim();
          const asOf = isIsoDateString(asOfRaw) ? asOfRaw : getTodayWitaIso();

          const conds = [eq(fatInvoices.type, invoiceType), sql`upper(trim(${fatInvoices.status})) in ('UNPAID', 'PARTIAL')`];
          if (q) {
            conds.push(or(ilike(fatInvoices.invoiceNo, like), ilike(fatInvoices.partnerName, like))!);
          }

          const rawRows = await db
            .select({
              id: fatInvoices.id,
              invoiceNo: fatInvoices.invoiceNo,
              date: fatInvoices.date,
              dueDate: fatInvoices.dueDate,
              partnerName: fatInvoices.partnerName,
              status: fatInvoices.status,
              totalAmount: fatInvoices.totalAmount,
              paidAmount: fatInvoices.paidAmount,
            })
            .from(fatInvoices)
            .where(and(...conds))
            .orderBy(asc(fatInvoices.dueDate), asc(fatInvoices.id))
            .limit(limit);

          const rows = rawRows.map((r) => {
            const totalAmount = toNum(r.totalAmount);
            const paidAmount = toNum(r.paidAmount);
            const sisaTagihan = Math.max(0, totalAmount - paidAmount);
            const due = r.dueDate || r.date;
            const hariLewatJatuhTempo = diffDaysIso(due, asOf) ?? 0;
            const bucket = hariLewatJatuhTempo <= 0 ? 'Belum Jatuh Tempo' : hariLewatJatuhTempo <= 30 ? '1-30 Hari' : hariLewatJatuhTempo <= 60 ? '31-60 Hari' : '>60 Hari';
            return { ...r, totalAmount, paidAmount, sisaTagihan, hariLewatJatuhTempo, bucket };
          });

          const bucketSum = (name: string) => rows.filter((r) => r.bucket === name).reduce((a, r) => a + r.sisaTagihan, 0);
          return NextResponse.json({
            ok: true,
            entity,
            report,
            filters: { ...baseFilters, asOf },
            rows,
            summary: {
              totalInvoices: rows.length,
              totalSisaTagihan: rows.reduce((a, r) => a + r.sisaTagihan, 0),
              nilaiBelumJatuhTempo: bucketSum('Belum Jatuh Tempo'),
              nilai1_30Hari: bucketSum('1-30 Hari'),
              nilai31_60Hari: bucketSum('31-60 Hari'),
              nilai60PlusHari: bucketSum('>60 Hari'),
            },
          });
        }

        default:
          return NextResponse.json({ ok: false, error: 'report tidak dikenal. Gunakan summary, valuasi_fifo, mutasi_stok, kartu_stok, rincian_stok, inbound_list, outbound_do, outbound_otd, opname_list, opname_discrep, atau procurement_list.' }, { status: 400 });
      }
    }

    const [inboundAgg, outboundAgg, otdRows, opnameAgg, procurementAgg, barangRows, fifoInboundRows, fifoOutboundRows] = await Promise.all([
      // Inbound & QC
      db
        .select({
          total: sql<number>`count(*)::int`,
          pendingQc: sql<number>`(count(*) filter (where upper(trim(${inboundLog.statusQc})) = 'PENDING_QC'))::int`,
          passed: sql<number>`(count(*) filter (where upper(trim(${inboundLog.statusQc})) = 'PASSED'))::int`,
          rejected: sql<number>`(count(*) filter (where upper(trim(${inboundLog.statusQc})) = 'REJECTED'))::int`,
          totalQty: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)`,
        })
        .from(inboundLog)
        .where(inboundWhere),
      // Outbound per No DO unik
      db
        .select({
          totalDo: sql<number>`count(distinct ${outboundLog.noDo})::int`,
          dalamProses: sql<number>`(count(distinct ${outboundLog.noDo}) filter (where upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED')))::int`,
          delivered: sql<number>`(count(distinct ${outboundLog.noDo}) filter (where upper(trim(${outboundLog.status})) = 'DELIVERED'))::int`,
        })
        .from(outboundLog)
        .where(outboundWhere),
      // OTD per No DO DELIVERED (MAX selisih; NULL tidak dihitung)
      db
        .select({
          otdOnTime: sql<number>`(count(*) filter (where ${deliveredGroup.maxSelisih} <= 0))::int`,
          otdDelay: sql<number>`(count(*) filter (where ${deliveredGroup.maxSelisih} > 0))::int`,
        })
        .from(deliveredGroup),
      // Stock Opname
      db
        .select({
          total: sql<number>`count(*)::int`,
          open: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) in ('OPEN', 'PENDING')))::int`,
          approved: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'))::int`,
          cancelled: sql<number>`(count(*) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'CANCELLED'))::int`,
          totalSelisihApproved: sql<string>`coalesce(sum(${stockOpname.selisih}) filter (where upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'), 0)`,
        })
        .from(stockOpname)
        .where(opnameWhere),
      // Procurement
      db
        .select({
          total: sql<number>`count(*)::int`,
          pending: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) = 'PENDING_APPROVAL'))::int`,
          approved: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) = 'APPROVED'))::int`,
          ordered: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) in ('ON_PROGRESS', 'PARTIAL')))::int`,
          received: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) = 'COMPLETED'))::int`,
          rejected: sql<number>`(count(*) filter (where upper(trim(${pengajuanOrder.status})) = 'REJECTED'))::int`,
        })
        .from(pengajuanOrder)
        .where(procurementWhere),
      // Valuasi FIFO (histori s.d. cutoff)
      db
        .select({ kodeBarang: masterBarang.kodeBarang, hppSatuan: masterBarang.hppSatuan, stokAwal: masterBarang.stokAwal, aktif: masterBarang.aktif })
        .from(masterBarang),
      db
        .select({
          kodeBarang: inboundLog.kodeBarang,
          id: inboundLog.id,
          tanggal: inboundLog.tanggal,
          noDokumen: inboundLog.noDokumen,
          qtyLolosQc: inboundLog.qtyLolosQc,
          hargaSatuan: inboundLog.hargaSatuan,
        })
        .from(inboundLog)
        .where(and(INBOUND_ACCEPTED_SQL, lte(inboundLog.tanggal, cutoff)))
        .orderBy(asc(inboundLog.tanggal), asc(inboundLog.id)),
      db
        .select({
          kodeBarang: outboundLog.kodeBarang,
          id: outboundLog.id,
          tanggal: outboundLog.tanggalOrder,
          qty: outboundLog.qty,
        })
        .from(outboundLog)
        .where(and(OUTBOUND_DEDUCTED_SQL, lte(outboundLog.tanggalOrder, cutoff)))
        .orderBy(asc(outboundLog.tanggalOrder), asc(outboundLog.id)),
    ]);

    const inboundRow = inboundAgg[0];
    const outboundRow = outboundAgg[0];
    const otdRow = otdRows[0];
    const opnameRow = opnameAgg[0];
    const procurementRow = procurementAgg[0];

    const otdOnTime = toNum(otdRow?.otdOnTime);
    const otdDelay = toNum(otdRow?.otdDelay);
    const otdDenom = otdOnTime + otdDelay;

    const fifoInboundBySku = new Map<string, Array<{ id: number; tanggal: string; noDokumen: string; qtyLolosQc: number; hargaSatuan: number }>>();
    for (const r of fifoInboundRows) {
      const arr = fifoInboundBySku.get(r.kodeBarang) ?? [];
      arr.push({ id: r.id, tanggal: r.tanggal, noDokumen: r.noDokumen, qtyLolosQc: toNum(r.qtyLolosQc), hargaSatuan: toNum(r.hargaSatuan) });
      fifoInboundBySku.set(r.kodeBarang, arr);
    }
    const fifoOutboundBySku = new Map<string, Array<{ id: number; tanggal: string; qty: number }>>();
    for (const r of fifoOutboundRows) {
      const arr = fifoOutboundBySku.get(r.kodeBarang) ?? [];
      arr.push({ id: r.id, tanggal: r.tanggal, qty: toNum(r.qty) });
      fifoOutboundBySku.set(r.kodeBarang, arr);
    }

    let totalSku = 0;
    let totalQty = 0;
    let totalNilaiFifo = 0;
    for (const b of barangRows) {
      if (!b.aktif) continue;
      totalSku += 1;
      const fifo = computeFifoLayers({
        stokAwal: toNum(b.stokAwal),
        fallbackHpp: toNum(b.hppSatuan),
        inboundLots: fifoInboundBySku.get(b.kodeBarang) || [],
        outboundEvents: fifoOutboundBySku.get(b.kodeBarang) || [],
      });
      totalQty += fifo.totalQtySisa;
      totalNilaiFifo += fifo.totalNilaiSisaFifo;
    }

    return NextResponse.json({
      ok: true,
      entity,
      period: { month, from: start, to: end, allDates },
      inbound: {
        total: toNum(inboundRow?.total),
        pendingQc: toNum(inboundRow?.pendingQc),
        passed: toNum(inboundRow?.passed),
        rejected: toNum(inboundRow?.rejected),
        totalQty: toNum(inboundRow?.totalQty),
      },
      outbound: {
        totalDo: toNum(outboundRow?.totalDo),
        dalamProses: toNum(outboundRow?.dalamProses),
        delivered: toNum(outboundRow?.delivered),
        otdOnTime,
        otdDelay,
        otdPercent: otdDenom > 0 ? Math.round((otdOnTime / otdDenom) * 100) : 0,
      },
      opname: {
        total: toNum(opnameRow?.total),
        open: toNum(opnameRow?.open),
        approved: toNum(opnameRow?.approved),
        cancelled: toNum(opnameRow?.cancelled),
        totalSelisihApproved: canViewOpnameResults(session.role) ? toNum(opnameRow?.totalSelisihApproved) : null,
      },
      procurement: {
        total: toNum(procurementRow?.total),
        pending: toNum(procurementRow?.pending),
        approved: toNum(procurementRow?.approved),
        ordered: toNum(procurementRow?.ordered),
        received: toNum(procurementRow?.received),
        rejected: toNum(procurementRow?.rejected),
      },
      stok: {
        totalSku,
        totalQty,
        totalNilaiFifo,
      },
    });
}
