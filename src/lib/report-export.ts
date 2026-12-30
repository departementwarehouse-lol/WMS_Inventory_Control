import { and, asc, desc, eq, gte, lte, sql } from 'drizzle-orm';

import type { WarehouseDb } from '@/db';
import { inboundLog, masterBarang, outboundLog, pengajuanOrder, stockOpname, fatTaxRecords, fatInvoices } from '@/db/schema/warehouse';
import { canAccessFat, canViewOpnameResults } from '@/lib/user-admin';
import { computeFifoLayers } from '@/lib/fifo';
import { buildWarehouseReport } from '@/lib/warehouse-report';
import type { WarehouseEntity } from '@/lib/entity';

export type ExportFilters = {
  month?: string;
  from?: string;
  to?: string;
  allDates?: boolean;
  status?: string;
  q?: string;
  kodeBarang?: string;
  ekspedisi?: string;
  outlet?: string;
  accountId?: string;
  kodeAkun?: string;
  periode?: string; // opname/monitoring
  asOfDate?: string;
  leadTimeDays?: number;
  safetyDays?: number;
  demandWindowDays?: number;
};

export type ExportResult = {
  title: string;
  sheetName: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null>>;
};

type Ctx = { db: WarehouseDb; entity: WarehouseEntity; session: { role: string } };

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}
function fmtDate(v: unknown): string {
  if (!v) return '';
  if (typeof v === 'string') return v.slice(0, 10);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v);
}
function s(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v);
}
function n(v: unknown): number | '' {
  if (v === null || v === undefined || v === '') return '';
  const num = Number(v);
  return Number.isFinite(num) ? num : '';
}

const REPORT_TAB_KEYS = new Set([
  'summary', 'valuasi_fifo', 'mutasi_stok', 'kartu_stok', 'rincian_stok',
  'inbound_list', 'outbound_do', 'outbound_otd', 'opname_list', 'opname_discrep', 'procurement_list',
  'fat_buku_besar', 'fat_neraca_saldo', 'fat_laba_rugi', 'fat_neraca', 'fat_aging_ar', 'fat_aging_ap',
]);

function filtersToSearchParams(filters: ExportFilters): URLSearchParams {
  const sp = new URLSearchParams();
  const set = (k: string, v: unknown) => {
    if (v === undefined || v === null) return;
    const str = String(v).trim();
    if (!str) return;
    sp.set(k, str);
  };
  set('month', filters.month);
  set('from', filters.from);
  set('to', filters.to);
  if (filters.allDates) sp.set('allDates', 'true');
  set('status', filters.status);
  set('q', filters.q);
  set('kodeBarang', filters.kodeBarang);
  set('ekspedisi', filters.ekspedisi);
  set('outlet', filters.outlet);
  set('accountId', filters.accountId);
  set('kodeAkun', filters.kodeAkun);
  return sp;
}

function summaryRowsFromPayload(entity: string, filters: ExportFilters, payload: any): ExportResult {
  const p = payload || {};
  const periodLabel = filters.allDates ? 'Semua Periode' : `${filters.from || filters.month || '(awal)'} s/d ${filters.to || filters.month || '(akhir)'}`;
  const inbound = p.inbound ?? {};
  const outbound = p.outbound ?? {};
  const opname = p.opname ?? {};
  const procurement = p.procurement ?? {};
  const stok = p.stok ?? {};
  const headers = ['Modul', 'Metrik', 'Nilai'];
  const rows: ExportResult['rows'] = [
    ['Periode', 'Label', periodLabel],
    ['Inbound', 'Total transaksi', toNum(inbound.total)],
    ['Inbound', 'Pending QC', toNum(inbound.pendingQc)],
    ['Inbound', 'Passed', toNum(inbound.passed)],
    ['Inbound', 'Rejected', toNum(inbound.rejected)],
    ['Inbound', 'Total qty lolos QC', toNum(inbound.totalQty)],
    ['Outbound', 'Total No DO unik', toNum(outbound.totalDo)],
    ['Outbound', 'Dalam proses', toNum(outbound.dalamProses)],
    ['Outbound', 'Delivered', toNum(outbound.delivered)],
    ['Outbound', 'OTD on-time', toNum(outbound.otdOnTime)],
    ['Outbound', 'OTD delay', toNum(outbound.otdDelay)],
    ['Outbound', 'OTD percent', toNum(outbound.otdPercent)],
    ['Opname', 'Total', toNum(opname.total)],
    ['Opname', 'Open', toNum(opname.open)],
    ['Opname', 'Approved', toNum(opname.approved)],
    ['Opname', 'Cancelled', toNum(opname.cancelled)],
    ['Opname', 'Total selisih approved', opname.totalSelisihApproved === null ? '' : toNum(opname.totalSelisihApproved)],
    ['Procurement', 'Total', toNum(procurement.total)],
    ['Procurement', 'Pending approval', toNum(procurement.pending)],
    ['Procurement', 'Approved', toNum(procurement.approved)],
    ['Procurement', 'Ordered', toNum(procurement.ordered)],
    ['Procurement', 'Received', toNum(procurement.received)],
    ['Procurement', 'Rejected', toNum(procurement.rejected)],
    ['Stok FIFO', 'Total SKU', toNum(stok.totalSku)],
    ['Stok FIFO', 'Total qty', toNum(stok.totalQty)],
    ['Stok FIFO', 'Total nilai FIFO', toNum(stok.totalNilaiFifo)],
  ];
  return { title: `Laporan Ringkasan ${entity}`, sheetName: 'Ringkasan', headers, rows };
}

const DETAIL_COLUMNS: Record<string, { headers: string[]; keys: string[] }> = {
  valuasi_fifo: { headers: ['Kode Barang', 'Nama Barang', 'Satuan', 'Saldo Akhir', 'Nilai FIFO', 'Rata-rata Biaya'], keys: ['kodeBarang', 'namaBarang', 'satuan', 'saldoAkhir', 'nilaiFifo', 'rataRataBiaya'] },
  mutasi_stok: { headers: ['Kode Barang', 'Nama Barang', 'Satuan', 'Masuk', 'Keluar', 'Saldo Akhir'], keys: ['kodeBarang', 'namaBarang', 'satuan', 'masuk', 'keluar', 'saldoAkhir'] },
  kartu_stok: { headers: ['Tanggal', 'Tipe', 'Referensi', 'Keterangan', 'Masuk', 'Keluar', 'Saldo'], keys: ['tanggal', 'tipe', 'referensi', 'keterangan', 'masuk', 'keluar', 'saldo'] },
  rincian_stok: { headers: ['Kode Barang', 'Nama Barang', 'Satuan', 'Saldo Awal', 'Masuk', 'Keluar', 'Saldo Akhir', 'Nilai FIFO', 'Rata-rata Biaya'], keys: ['kodeBarang', 'namaBarang', 'satuan', 'saldoAwal', 'masuk', 'keluar', 'saldoAkhir', 'nilaiFifo', 'rataRataBiaya'] },
  inbound_list: { headers: ['ID', 'Tanggal', 'No SJ / Dokumen', 'Kode Barang', 'Nama Barang', 'Qty', 'Status QC', 'PIC'], keys: ['id', 'tanggal', 'noSj', 'kodeBarang', 'namaBarang', 'qty', 'statusQc', 'pic'] },
  outbound_do: { headers: ['No DO', 'Tanggal Order', 'Outlet', 'Ekspedisi', 'Jml SKU', 'Total Qty', 'Status', 'Selisih Hari'], keys: ['noDo', 'tanggalOrder', 'outlet', 'ekspedisi', 'jumlahSku', 'totalQty', 'status', 'selisihHari'] },
  outbound_otd: { headers: ['Outlet / Tujuan', 'Total DO', 'On-Time', 'Delay', 'OTD %'], keys: ['outlet', 'totalDo', 'onTime', 'delay', 'otdPercent'] },
  opname_list: { headers: ['Periode', 'Tanggal SO', 'Kode Barang', 'Nama Barang', 'Stok Sistem', 'Stok Fisik', 'Selisih', 'Status', 'PIC Hitung', 'PIC Discrep', 'PIC Approve', 'Alasan Selisih'], keys: ['periode', 'tanggalSo', 'kodeBarang', 'namaBarang', 'stokSistem', 'stokFisik', 'selisih', 'statusRekonsiliasi', 'pic', 'picDiscrep', 'picApprove', 'alasanSelisih'] },
  opname_discrep: { headers: ['Tanggal SO', 'Periode', 'Kode Barang', 'Nama Barang', 'Status', 'PIC Hitung', 'PIC Discrep', 'PIC Approve', 'Stok Fisik', 'Stok Sistem', 'Selisih', 'Alasan Selisih'], keys: ['tanggalSo', 'periode', 'kodeBarang', 'namaBarang', 'statusRekonsiliasi', 'picAwal', 'picDiscrep', 'picApprove', 'stokFisik', 'stokSistem', 'selisih', 'alasanSelisih'] },
  procurement_list: { headers: ['No. PO / Dokumen', 'Tanggal', 'Supplier', 'Perihal', 'Status', 'Jenis Dokumen', 'Qty Order', 'Harga Satuan', 'Total Nilai', 'Approved By', 'Approved At', 'Catatan'], keys: ['noPoSupplier', 'tanggalPengajuan', 'supplier', 'perihal', 'status', 'jenisDokumen', 'qtyOrder', 'hargaSatuan', 'totalNilai', 'approvedBy', 'approvedAt', 'catatan'] },
  fat_buku_besar: { headers: ['Tanggal', 'No Jurnal', 'Keterangan', 'Memo', 'Debit', 'Kredit', 'Saldo'], keys: ['tanggal', 'journalNo', 'keterangan', 'memo', 'debit', 'credit', 'saldo'] },
  fat_neraca_saldo: { headers: ['Kode Akun', 'Nama Akun', 'Kategori', 'Normal', 'Debit', 'Kredit', 'Saldo'], keys: ['code', 'name', 'category', 'normalBalance', 'debit', 'credit', 'balance'] },
  fat_laba_rugi: { headers: ['Kode', 'Akun', 'Kategori', 'Normal', 'Debit', 'Kredit', 'Nilai'], keys: ['kodeAkun', 'namaAkun', 'kategori', 'normalBalance', 'debit', 'credit', 'amount'] },
  fat_neraca: { headers: ['Kode', 'Akun', 'Kategori', 'Normal', 'Debit', 'Kredit', 'Saldo'], keys: ['kodeAkun', 'namaAkun', 'kategori', 'normalBalance', 'debit', 'credit', 'amount'] },
  fat_aging_ar: { headers: ['No Faktur', 'Tanggal', 'Jatuh Tempo', 'Customer', 'Total', 'Dibayar', 'Sisa', 'Hari Lewat', 'Bucket'], keys: ['invoiceNo', 'date', 'dueDate', 'partnerName', 'totalAmount', 'paidAmount', 'sisaTagihan', 'hariLewatJatuhTempo', 'bucket'] },
  fat_aging_ap: { headers: ['No Faktur', 'Tanggal', 'Jatuh Tempo', 'Supplier', 'Total', 'Dibayar', 'Sisa', 'Hari Lewat', 'Bucket'], keys: ['invoiceNo', 'date', 'dueDate', 'partnerName', 'totalAmount', 'paidAmount', 'sisaTagihan', 'hariLewatJatuhTempo', 'bucket'] },
};

async function exportFromWarehouseReport(ctx: Ctx, report: string, filters: ExportFilters): Promise<ExportResult> {
  const sp = filtersToSearchParams(filters);
  sp.set('report', report);
  const res = await buildWarehouseReport(ctx, sp);
  const json = await res.json();
  if (!json?.ok) {
    throw new Error(json?.error || 'Gagal mengambil data laporan.');
  }
  if (report === 'summary') {
    return summaryRowsFromPayload(ctx.entity, filters, json);
  }
  let spec = DETAIL_COLUMNS[report];
  if (report === 'opname_discrep' && !canViewOpnameResults(ctx.session.role)) {
    const allowed = new Set(['tanggalSo', 'periode', 'kodeBarang', 'namaBarang', 'statusRekonsiliasi', 'picAwal', 'picDiscrep', 'picApprove', 'stokFisik']);
    const idxs = (spec?.keys || []).map((k, i) => ({ k, i })).filter((x) => allowed.has(x.k));
    spec = { headers: idxs.map((x) => spec!.headers[x.i]), keys: idxs.map((x) => x.k) };
  }
  if (report === 'opname_list' && !canViewOpnameResults(ctx.session.role)) {
    const allowed = new Set(['periode', 'tanggalSo', 'kodeBarang', 'namaBarang', 'stokFisik', 'statusRekonsiliasi', 'pic', 'picDiscrep', 'picApprove']);
    const idxs = (spec?.keys || []).map((k, i) => ({ k, i })).filter((x) => allowed.has(x.k));
    spec = { headers: idxs.map((x) => spec!.headers[x.i]), keys: idxs.map((x) => x.k) };
  }
  if (!spec) {
    const rows = Array.isArray(json.rows) ? json.rows : [];
    const keys = rows[0] ? Object.keys(rows[0]) : [];
    return {
      title: `Laporan ${report} ${ctx.entity}`,
      sheetName: report.slice(0, 31),
      headers: keys,
      rows: rows.map((r: any) => keys.map((k) => (r?.[k] ?? '') as any)),
    };
  }
  const rows = Array.isArray(json.rows) ? json.rows : [];
  return {
    title: `Laporan ${report} ${ctx.entity}`,
    sheetName: report.slice(0, 31),
    headers: spec.headers,
    rows: rows.map((r: any) => spec.keys.map((k) => {
      const v = r?.[k];
      if (v === null || v === undefined) return '';
      if (typeof v === 'number' || typeof v === 'boolean') return v;
      return String(v);
    })),
  };
}

async function exportOpnameHistory(ctx: Ctx, filters: ExportFilters): Promise<ExportResult> {
  if (!canViewOpnameResults(ctx.session.role)) {
    const err: any = new Error('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat mengekspor hasil stock opname.');
    err.status = 403;
    throw err;
  }
  const periode = String(filters.periode || filters.month || '').trim();
  const allDates = !!filters.allDates;
  const statusFilter = String(filters.status || '').trim().toUpperCase();
  const q = String(filters.q || '').trim().toLowerCase();
  const conds: any[] = [];
  if (!allDates && periode) conds.push(eq(stockOpname.periode, periode));
  if (statusFilter && statusFilter !== 'ALL') conds.push(eq(stockOpname.statusRekonsiliasi, statusFilter));
  const whereClause = conds.length ? and(...conds) : undefined;
  const rows = await ctx.db
    .select({
      periode: stockOpname.periode,
      tanggalSo: stockOpname.tanggalSo,
      kodeBarang: stockOpname.kodeBarang,
      namaBarang: stockOpname.namaBarang,
      stokSistem: stockOpname.stokSistem,
      stokFisik: stockOpname.stokFisik,
      selisih: stockOpname.selisih,
      statusRekonsiliasi: stockOpname.statusRekonsiliasi,
      alasanSelisih: stockOpname.alasanSelisih,
      pic: stockOpname.pic,
      picDiscrep: stockOpname.picDiscrep,
      picApprove: stockOpname.picApprove,
    })
    .from(stockOpname)
    .where(whereClause)
    .orderBy(desc(stockOpname.tanggalSo), desc(stockOpname.id))
    .limit(20000);
  const filtered = q
    ? rows.filter((r) => `${r.kodeBarang} ${r.namaBarang || ''} ${r.pic || ''} ${r.picDiscrep || ''} ${r.picApprove || ''}`.toLowerCase().includes(q))
    : rows;
  return {
    title: `Opname ${ctx.entity} ${allDates ? 'Semua' : periode || 'Periode'}`,
    sheetName: 'Opname',
    headers: ['Periode', 'Tanggal SO', 'Kode Barang', 'Nama Barang', 'Stok Sistem', 'Stok Fisik', 'Selisih', 'Status', 'PIC Hitung', 'PIC Discrep', 'PIC Approve', 'Alasan Selisih'],
    rows: filtered.map((r) => [s(r.periode), s(r.tanggalSo), s(r.kodeBarang), s(r.namaBarang), toNum(r.stokSistem), r.stokFisik === null ? '' : toNum(r.stokFisik), r.selisih === null ? '' : toNum(r.selisih), s(r.statusRekonsiliasi), s(r.pic), s(r.picDiscrep), s(r.picApprove), s(r.alasanSelisih)]),
  };
}

async function exportStockSummary(ctx: Ctx, filters: ExportFilters): Promise<ExportResult> {
  const from = String(filters.from || '').trim();
  const to = String(filters.to || '').trim();
  // mirror /api/warehouse/[entity]/stock summary logic
  const [barangRows, inboundRows, outboundRows, fifoInboundRows, fifoOutboundRows, opnameAdjRows] = await Promise.all([
    ctx.db.select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang, satuan: masterBarang.satuan, kategori: masterBarang.kategori, minStok: masterBarang.minStok, stokAwal: masterBarang.stokAwal, hppSatuan: masterBarang.hppSatuan, aktif: masterBarang.aktif }).from(masterBarang),
    ctx.db.select({ kodeBarang: inboundLog.kodeBarang, qty: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` }).from(inboundLog).where(and(sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'RECEIVED', 'PUTAWAY COMPLETED')`, ...(from ? [gte(inboundLog.tanggal, from)] : []), ...(to ? [lte(inboundLog.tanggal, to)] : []))).groupBy(inboundLog.kodeBarang),
    ctx.db.select({ kodeBarang: outboundLog.kodeBarang, qty: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog).where(and(sql`upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED', 'DELIVERED')`, ...(from ? [gte(outboundLog.tanggalOrder, from)] : []), ...(to ? [lte(outboundLog.tanggalOrder, to)] : []))).groupBy(outboundLog.kodeBarang),
    ctx.db.select({ kodeBarang: inboundLog.kodeBarang, id: inboundLog.id, tanggal: inboundLog.tanggal, noDokumen: inboundLog.noDokumen, qtyLolosQc: inboundLog.qtyLolosQc, hargaSatuan: inboundLog.hargaSatuan }).from(inboundLog).where(sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'RECEIVED', 'PUTAWAY COMPLETED')`).orderBy(asc(inboundLog.tanggal), asc(inboundLog.id)),
    ctx.db.select({ kodeBarang: outboundLog.kodeBarang, id: outboundLog.id, tanggal: outboundLog.tanggalOrder, qty: outboundLog.qty }).from(outboundLog).where(sql`upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED', 'DELIVERED')`).orderBy(asc(outboundLog.tanggalOrder), asc(outboundLog.id)),
    ctx.db.select({ kodeBarang: stockOpname.kodeBarang, total: sql<string>`coalesce(sum(${stockOpname.selisih}), 0)` }).from(stockOpname).where(sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'`).groupBy(stockOpname.kodeBarang),
  ]);
  const inMap = new Map(inboundRows.map((r) => [r.kodeBarang, toNum(r.qty)]));
  const outMap = new Map(outboundRows.map((r) => [r.kodeBarang, toNum(r.qty)]));
  const adjMap = new Map(opnameAdjRows.map((r) => [r.kodeBarang, toNum(r.total)]));
  const fifoInBySku = new Map<string, Array<{ id: number; tanggal: string; noDokumen: string; qtyLolosQc: number; hargaSatuan: number }>>();
  for (const r of fifoInboundRows) { const arr = fifoInBySku.get(r.kodeBarang) ?? []; arr.push({ id: r.id, tanggal: r.tanggal, noDokumen: r.noDokumen, qtyLolosQc: toNum(r.qtyLolosQc), hargaSatuan: toNum(r.hargaSatuan) }); fifoInBySku.set(r.kodeBarang, arr); }
  const fifoOutBySku = new Map<string, Array<{ id: number; tanggal: string; qty: number }>>();
  for (const r of fifoOutboundRows) { const arr = fifoOutBySku.get(r.kodeBarang) ?? []; arr.push({ id: r.id, tanggal: r.tanggal, qty: toNum(r.qty) }); fifoOutBySku.set(r.kodeBarang, arr); }

  const rows = barangRows.map((b) => {
    const masuk = inMap.get(b.kodeBarang) || 0;
    const keluar = outMap.get(b.kodeBarang) || 0;
    const adj = adjMap.get(b.kodeBarang) || 0;
    const sisa = toNum(b.stokAwal) + masuk - keluar + adj;
    const fifo = computeFifoLayers({ stokAwal: toNum(b.stokAwal), fallbackHpp: toNum(b.hppSatuan), inboundLots: fifoInBySku.get(b.kodeBarang) || [], outboundEvents: fifoOutBySku.get(b.kodeBarang) || [] });
    const status = sisa <= 0 ? 'KOSONG' : sisa <= toNum(b.minStok) ? 'MENIPIS' : 'AMAN';
    return [s(b.kodeBarang), s(b.namaBarang), s(b.satuan), s(b.kategori), toNum(b.stokAwal), masuk, keluar, sisa, toNum(b.minStok), status, b.aktif ? 'AKTIF' : 'NONAKTIF', fifo.totalNilaiSisaFifo, fifo.avgCostFifo];
  });
  return {
    title: `Stok ${ctx.entity} ${from || ''}_${to || ''}`.trim(),
    sheetName: 'Stok',
    headers: ['Kode Barang', 'Nama Barang', 'Satuan', 'Kategori', 'Stok Awal', 'Stok Masuk', 'Stok Keluar', 'Sisa', 'Min Stok', 'Status', 'Aktif', 'Nilai FIFO', 'Rata-rata Biaya'],
    rows,
  };
}

async function exportPlanningRop(ctx: Ctx, filters: ExportFilters): Promise<ExportResult> {
  const asOfDate = String(filters.asOfDate || filters.to || '').trim() || new Date().toISOString().slice(0, 10);
  const leadTimeDays = Math.max(1, Number(filters.leadTimeDays || 14));
  const safetyDays = Math.max(0, Number(filters.safetyDays || 7));
  const demandWindowDays = Math.max(7, Number(filters.demandWindowDays || 30));
  const from = new Date(asOfDate + 'T00:00:00Z');
  from.setUTCDate(from.getUTCDate() - demandWindowDays);
  const fromIso = from.toISOString().slice(0, 10);
  const [barangRows, outRows, outAllRows, inRows, opnameAdjRows] = await Promise.all([
    ctx.db.select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang, satuan: masterBarang.satuan, minStok: masterBarang.minStok, stokAwal: masterBarang.stokAwal, aktif: masterBarang.aktif }).from(masterBarang),
    ctx.db.select({ kodeBarang: outboundLog.kodeBarang, total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog).where(and(sql`upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED', 'DELIVERED')`, gte(outboundLog.tanggalOrder, fromIso), lte(outboundLog.tanggalOrder, asOfDate))).groupBy(outboundLog.kodeBarang),
    ctx.db.select({ kodeBarang: outboundLog.kodeBarang, total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog).where(and(sql`upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED', 'DELIVERED')`, lte(outboundLog.tanggalOrder, asOfDate))).groupBy(outboundLog.kodeBarang),
    ctx.db.select({ kodeBarang: inboundLog.kodeBarang, total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` }).from(inboundLog).where(and(sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'RECEIVED', 'PUTAWAY COMPLETED')`, lte(inboundLog.tanggal, asOfDate))).groupBy(inboundLog.kodeBarang),
    ctx.db.select({ kodeBarang: stockOpname.kodeBarang, total: sql<string>`coalesce(sum(${stockOpname.selisih}), 0)` }).from(stockOpname).where(and(sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'`, lte(stockOpname.tanggalSo, asOfDate))).groupBy(stockOpname.kodeBarang),
  ]);
  const outWindow = new Map(outRows.map((r) => [r.kodeBarang, toNum(r.total)]));
  const outAll = new Map(outAllRows.map((r) => [r.kodeBarang, toNum(r.total)]));
  const inMap = new Map(inRows.map((r) => [r.kodeBarang, toNum(r.total)]));
  const adjMap = new Map(opnameAdjRows.map((r) => [r.kodeBarang, toNum(r.total)]));
  const rows = barangRows.filter((b) => b.aktif).map((b) => {
    const demand = outWindow.get(b.kodeBarang) || 0;
    const avgDaily = demand / demandWindowDays;
    const rop = Math.ceil(avgDaily * (leadTimeDays + safetyDays));
    const onHand = toNum(b.stokAwal) + (inMap.get(b.kodeBarang) || 0) - (outAll.get(b.kodeBarang) || 0) + (adjMap.get(b.kodeBarang) || 0);
    const roq = Math.max(0, rop - onHand);
    const status = onHand <= 0 ? 'KOSONG' : onHand <= rop ? 'ORDER NOW' : onHand <= rop * 1.2 ? 'MONITOR' : 'AMAN';
    return [s(b.kodeBarang), s(b.namaBarang), s(b.satuan), onHand, toNum(demand), Number(avgDaily.toFixed(4)), leadTimeDays, safetyDays, rop, roq, status];
  });
  return { title: `ROP ROQ ${ctx.entity} ${asOfDate}`, sheetName: 'ROP ROQ', headers: ['Kode Barang', 'Nama Barang', 'Satuan', 'Stok Saat Ini', `Demand ${demandWindowDays} Hari`, 'Avg/Hari', 'Lead Time', 'Safety Days', 'ROP', 'ROQ', 'Status'], rows };
}

async function exportPlanningProjection(ctx: Ctx, filters: ExportFilters): Promise<ExportResult> {
  const periode = String(filters.periode || filters.month || '').trim();
  if (!periode) throw new Error('Periode proyeksi wajib diisi.');
  const [projRows, barangRows, inRows, outRows, adjRows] = await Promise.all([
    ctx.db.execute(sql`SELECT kode_barang, nama_barang, qty_proyeksi, catatan FROM stock_projection WHERE periode = ${periode} ORDER BY kode_barang`),
    ctx.db.select({ kodeBarang: masterBarang.kodeBarang, namaBarang: masterBarang.namaBarang, satuan: masterBarang.satuan, stokAwal: masterBarang.stokAwal }).from(masterBarang),
    ctx.db.select({ kodeBarang: inboundLog.kodeBarang, total: sql<string>`coalesce(sum(${inboundLog.qtyLolosQc}), 0)` }).from(inboundLog).where(sql`upper(trim(replace(${inboundLog.statusQc}, '_', ' '))) in ('PASSED', 'RECEIVED', 'PUTAWAY COMPLETED')`).groupBy(inboundLog.kodeBarang),
    ctx.db.select({ kodeBarang: outboundLog.kodeBarang, total: sql<string>`coalesce(sum(${outboundLog.qty}), 0)` }).from(outboundLog).where(sql`upper(trim(${outboundLog.status})) in ('PICKED', 'DISPATCHED', 'DELIVERED')`).groupBy(outboundLog.kodeBarang),
    ctx.db.select({ kodeBarang: stockOpname.kodeBarang, total: sql<string>`coalesce(sum(${stockOpname.selisih}), 0)` }).from(stockOpname).where(sql`upper(trim(${stockOpname.statusRekonsiliasi})) = 'APPROVED'`).groupBy(stockOpname.kodeBarang),
  ]);
  const inMap = new Map(inRows.map((r) => [r.kodeBarang, toNum(r.total)]));
  const outMap = new Map(outRows.map((r) => [r.kodeBarang, toNum(r.total)]));
  const adjMap = new Map(adjRows.map((r) => [r.kodeBarang, toNum(r.total)]));
  const barangMap = new Map(barangRows.map((b) => [b.kodeBarang, b]));
  const list = (((projRows as any).rows || projRows || []) as any[]);
  const rows = list.map((r: any) => {
    const kode = String(r.kode_barang ?? r.kodeBarang ?? '');
    const b = barangMap.get(kode);
    const sisa = b ? toNum(b.stokAwal) + (inMap.get(kode) || 0) - (outMap.get(kode) || 0) + (adjMap.get(kode) || 0) : 0;
    const proy = toNum(r.qty_proyeksi ?? r.qtyProyeksi);
    const avail = proy > 0 ? (sisa / proy) * 100 : null;
    return [kode, String(r.nama_barang ?? r.namaBarang ?? b?.namaBarang ?? ''), String(b?.satuan ?? ''), sisa, proy, avail === null ? '' : Number(avail.toFixed(2)), String(r.catatan ?? '')];
  });
  return { title: `Proyeksi Stock ${ctx.entity} ${periode}`, sheetName: 'Proyeksi', headers: ['Kode Barang', 'Nama Barang', 'Satuan', 'Sisa Stok', 'Qty Proyeksi', 'Stock Available %', 'Catatan'], rows };
}

async function exportProcurementHistory(ctx: Ctx, filters: ExportFilters): Promise<ExportResult> {
  const rows = await ctx.db.select().from(pengajuanOrder).orderBy(desc(pengajuanOrder.tanggalPengajuan), desc(pengajuanOrder.id)).limit(20000);
  const statusFilter = String(filters.status || '').trim().toUpperCase();
  const q = String(filters.q || '').trim().toLowerCase();
  const filtered = rows.filter((r: any) => {
    if (statusFilter && statusFilter !== 'ALL' && String(r.status || '').toUpperCase() !== statusFilter) return false;
    if (!q) return true;
    return `${r.noPoSupplier || ''} ${r.supplier || ''} ${r.perihal || ''}`.toLowerCase().includes(q);
  });
  return {
    title: `Procurement ${ctx.entity}`,
    sheetName: 'Procurement',
    headers: ['No. PO / Dokumen', 'Tanggal', 'Supplier', 'Perihal', 'Status', 'Jenis Dokumen', 'Qty Order', 'Harga Satuan', 'Total Nilai', 'Approved By', 'Approved At', 'Catatan'],
    rows: filtered.map((r: any) => [s(r.noPoSupplier), s(r.tanggalPengajuan), s(r.supplier), s(r.perihal), s(r.status), s(r.jenisDokumen), toNum(r.qtyOrder), toNum(r.hargaSatuan), toNum(r.totalNilai), s(r.approvedBy), r.approvedAt ? new Date(r.approvedAt).toISOString() : '', s(r.catatan)]),
  };
}

async function exportFatTax(ctx: Ctx, filters: ExportFilters): Promise<ExportResult> {
  if (!canAccessFat(ctx.session.role)) {
    const err: any = new Error('Akses ditolak. Laporan pajak hanya untuk role FAT.');
    err.status = 403;
    throw err;
  }
  const month = String(filters.month || '').trim();
  const q = String(filters.q || '').trim().toLowerCase();
  const conds: any[] = [];
  if (/^\d{4}-\d{2}$/.test(month)) {
    conds.push(gte(fatTaxRecords.taxDate, `${month}-01`));
    conds.push(lte(fatTaxRecords.taxDate, `${month}-31`));
  }
  const rows = await ctx.db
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
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(fatTaxRecords.taxDate), desc(fatTaxRecords.id))
    .limit(20000);
  const filtered = q
    ? rows.filter((r: any) => `${r.nsfp || ''} ${r.notes || ''} ${r.invoiceNo || ''} ${r.partnerName || ''}`.toLowerCase().includes(q))
    : rows;
  return {
    title: `Rekap Pajak ${ctx.entity} ${month || 'Semua'}`,
    sheetName: 'Pajak',
    headers: ['Jenis Pajak', 'No Faktur', 'Tipe Invoice', 'Lawan Transaksi', 'Tanggal Invoice', 'Tanggal Pajak', 'NSFP', 'DPP', 'Tarif %', 'Jumlah Pajak', 'Status', 'Catatan'],
    rows: filtered.map((r: any) => [s(r.taxType), s(r.invoiceNo), s(r.invoiceType), s(r.partnerName), s(r.invoiceDate), s(r.taxDate), s(r.nsfp), toNum(r.dppAmount), toNum(r.taxRate), toNum(r.taxAmount), s(r.status), s(r.notes)]),
  };
}

async function exportMonitoringSo(ctx: Ctx, filters: ExportFilters): Promise<ExportResult> {
  if (!canViewOpnameResults(ctx.session.role)) {
    const err: any = new Error('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat mengekspor Monitoring SO.');
    err.status = 403;
    throw err;
  }
  const periode = String(filters.periode || filters.month || '').trim();
  const conds: any[] = [];
  if (periode) conds.push(eq(stockOpname.periode, periode));
  const rows = await ctx.db.select().from(stockOpname).where(conds.length ? and(...conds) : undefined).orderBy(desc(stockOpname.tanggalSo), desc(stockOpname.id)).limit(20000);
  return {
    title: `Monitoring SO ${ctx.entity} ${periode || 'Semua'}`,
    sheetName: 'Monitoring SO',
    headers: ['Tanggal SO', 'Periode', 'Kode Barang', 'Nama Barang', 'Stok Sistem', 'Stok Fisik', 'Selisih', 'Status', 'PIC Hitung', 'PIC Discrep', 'PIC Approve', 'Analisa Penyebab'],
    rows: rows.map((r: any) => [s(r.tanggalSo), s(r.periode), s(r.kodeBarang), s(r.namaBarang), toNum(r.stokSistem), toNum(r.stokFisik), toNum(r.selisih), s(r.statusRekonsiliasi), s(r.pic), s(r.picDiscrep), s(r.picApprove), s(r.alasanSelisih)]),
  };
}

export async function resolveReportExport(ctx: Ctx, report: string, filters: ExportFilters): Promise<ExportResult> {
  const key = String(report || '').trim();
  if (!key) throw new Error('Jenis laporan wajib diisi.');
  if (REPORT_TAB_KEYS.has(key)) return exportFromWarehouseReport(ctx, key, filters);
  switch (key) {
    case 'opname_history': return exportOpnameHistory(ctx, filters);
    case 'stock_summary': return exportStockSummary(ctx, filters);
    case 'planning_rop': return exportPlanningRop(ctx, filters);
    case 'planning_projection': return exportPlanningProjection(ctx, filters);
    case 'procurement_history': return exportProcurementHistory(ctx, filters);
    case 'fat_tax': return exportFatTax(ctx, filters);
    case 'monitoring_so': return exportMonitoringSo(ctx, filters);
    default:
      throw new Error(`Jenis laporan tidak didukung: ${key}`);
  }
}
