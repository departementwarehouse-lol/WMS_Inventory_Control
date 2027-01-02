'use client';

import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import DialogModal from '@/components/ui/DialogModal';
import SearchableSelect, { type SearchableOption } from '@/components/ui/SearchableSelect';
import { downloadCsv } from '@/lib/import-export';
import { shareOrOpenWa } from '@/lib/whatsapp-share';
import ExportGsheetButton from '@/components/ui/ExportGsheetButton';
import type { ReportsDetailPayload, ReportsPayload, StockItem, WarehouseEntity } from './types';
import { buttonGhost, buttonPrimary, inputStyle, kpiGrid, panel, tableStyle, td, th } from './shared';

type ReportItem = { key: string; label: string; desc: string };
type ReportGroup = { category: string; items: ReportItem[] };
type Col = { key: string; label: string; align?: 'left' | 'right'; format?: 'num' | 'rupiah' | 'percent' };
type ReportIconName = 'chart' | 'layers' | 'tray' | 'truck' | 'clipboard' | 'cart' | 'arrows' | 'file' | 'clock' | 'book' | 'scale';

const REPORT_MENU: ReportGroup[] = [
  {
    category: 'Ringkasan Eksekutif',
    items: [{ key: 'summary', label: 'Ringkasan Operasional', desc: '5 KPI terpadu lintas modul + salin WhatsApp.' }],
  },
  {
    category: 'Persediaan',
    items: [
      { key: 'valuasi_fifo', label: 'Valuasi Persediaan (FIFO)', desc: 'Nilai persediaan per SKU berdasarkan layer FIFO.' },
      { key: 'mutasi_stok', label: 'Mutasi Barang', desc: 'Masuk, keluar, dan saldo akhir per SKU pada rentang tanggal.' },
      { key: 'kartu_stok', label: 'Kartu Stok', desc: 'Riwayat kronologis masuk, keluar, dan saldo berjalan per barang.' },
      { key: 'rincian_stok', label: 'Rincian Stok Persediaan', desc: 'Posisi stok lengkap per SKU: saldo awal, mutasi, saldo akhir, dan nilai FIFO.' },
    ],
  },
  {
    category: 'Penerimaan (Inbound & QC)',
    items: [{ key: 'inbound_list', label: 'Daftar Penerimaan Barang', desc: 'Rincian penerimaan barang beserta status QC.' }],
  },
  {
    category: 'Pengiriman (Outbound DO)',
    items: [
      { key: 'outbound_do', label: 'Daftar Pengiriman per No. DO', desc: 'Satu baris per No. DO beserta jumlah SKU dan qty.' },
      { key: 'outbound_otd', label: 'Analisis OTD per Outlet', desc: 'Ketepatan waktu pengiriman per outlet tujuan.' },
    ],
  },
  {
    category: 'Stock Opname',
    items: [
      { key: 'opname_list', label: 'Laporan Selisih & Rekonsiliasi', desc: 'Selisih stok sistem vs fisik dan status rekonsiliasi.' },
      { key: 'opname_discrep', label: 'Stock Opname — Discrepancy', desc: 'Daftar item discrepancy, PIC awal vs PIC discrep, dan hasil hitung ulang.' },
    ],
  },
  {
    category: 'Pembelian (Procurement)',
    items: [{ key: 'procurement_list', label: 'Daftar Pengajuan Order (PO)', desc: 'Dokumen PO beserta status approval.' }],
  },
];

const FAT_REPORT_GROUP: ReportGroup = {
  category: 'Keuangan & Akuntansi',
  items: [
    { key: 'fat_buku_besar', label: 'Buku Besar', desc: 'Mutasi kronologis per akun FAT beserta saldo berjalan.' },
    { key: 'fat_neraca_saldo', label: 'Neraca Saldo', desc: 'Rekap saldo seluruh akun aktif (debit, kredit, saldo akhir).' },
    { key: 'fat_laba_rugi', label: 'Laba Rugi (Profit & Loss)', desc: 'Pendapatan, HPP, beban, dan laba bersih periode.' },
    { key: 'fat_neraca', label: 'Neraca (Balance Sheet)', desc: 'Posisi aset, liabilitas, dan ekuitas kumulatif.' },
    { key: 'fat_aging_ar', label: 'Aging Piutang (AR)', desc: 'Umur piutang usaha berdasarkan jatuh tempo.' },
    { key: 'fat_aging_ap', label: 'Aging Hutang (AP)', desc: 'Umur hutang usaha berdasarkan jatuh tempo.' },
  ],
};

const CATEGORY_META: Record<string, { icon: ReportIconName; description: string }> = {
  'Ringkasan Eksekutif': { icon: 'chart', description: 'Ringkasan KPI operasional lintas modul.' },
  'Persediaan': { icon: 'layers', description: 'Valuasi FIFO, mutasi, kartu stok, dan rincian persediaan.' },
  'Penerimaan (Inbound & QC)': { icon: 'tray', description: 'Daftar penerimaan barang dan status QC.' },
  'Pengiriman (Outbound DO)': { icon: 'truck', description: 'Pengiriman per No DO dan analisis OTD outlet.' },
  'Stock Opname': { icon: 'clipboard', description: 'Selisih dan rekonsiliasi stock opname.' },
  'Pembelian (Procurement)': { icon: 'cart', description: 'Pengajuan order dan status approval.' },
  'Keuangan & Akuntansi': { icon: 'book', description: 'Buku besar dan neraca saldo akuntansi.' },
};

const REPORT_ICONS: Record<string, ReportIconName> = {
  summary: 'chart', valuasi_fifo: 'layers', mutasi_stok: 'arrows', kartu_stok: 'file', rincian_stok: 'clipboard',
  inbound_list: 'tray', outbound_do: 'truck', outbound_otd: 'clock', opname_list: 'clipboard', opname_discrep: 'clipboard', procurement_list: 'cart',
  fat_buku_besar: 'book', fat_neraca_saldo: 'scale',
  fat_laba_rugi: 'chart', fat_neraca: 'scale', fat_aging_ar: 'clock', fat_aging_ap: 'clock',
};

const REPORT_COLUMNS: Record<string, Col[]> = {
  valuasi_fifo: [
    { key: 'kodeBarang', label: 'Kode Barang' },
    { key: 'namaBarang', label: 'Nama Barang' },
    { key: 'satuan', label: 'Satuan' },
    { key: 'saldoAkhir', label: 'Saldo Akhir', align: 'right', format: 'num' },
    { key: 'nilaiFifo', label: 'Nilai FIFO', align: 'right', format: 'rupiah' },
    { key: 'rataRataBiaya', label: 'Rata-rata Biaya', align: 'right', format: 'rupiah' },
  ],
  mutasi_stok: [
    { key: 'kodeBarang', label: 'Kode Barang' },
    { key: 'namaBarang', label: 'Nama Barang' },
    { key: 'satuan', label: 'Satuan' },
    { key: 'masuk', label: 'Masuk', align: 'right', format: 'num' },
    { key: 'keluar', label: 'Keluar', align: 'right', format: 'num' },
    { key: 'saldoAkhir', label: 'Saldo Akhir', align: 'right', format: 'num' },
  ],
  kartu_stok: [
    { key: 'tanggal', label: 'Tanggal' },
    { key: 'tipe', label: 'Tipe' },
    { key: 'referensi', label: 'Referensi' },
    { key: 'keterangan', label: 'Keterangan' },
    { key: 'masuk', label: 'Masuk', align: 'right', format: 'num' },
    { key: 'keluar', label: 'Keluar', align: 'right', format: 'num' },
    { key: 'saldo', label: 'Saldo', align: 'right', format: 'num' },
  ],
  rincian_stok: [
    { key: 'kodeBarang', label: 'Kode Barang' },
    { key: 'namaBarang', label: 'Nama Barang' },
    { key: 'satuan', label: 'Satuan' },
    { key: 'saldoAwal', label: 'Saldo Awal', align: 'right', format: 'num' },
    { key: 'masuk', label: 'Masuk', align: 'right', format: 'num' },
    { key: 'keluar', label: 'Keluar', align: 'right', format: 'num' },
    { key: 'saldoAkhir', label: 'Saldo Akhir', align: 'right', format: 'num' },
    { key: 'rataRataBiaya', label: 'Rata-rata Biaya', align: 'right', format: 'rupiah' },
    { key: 'nilaiFifo', label: 'Nilai FIFO', align: 'right', format: 'rupiah' },
  ],
  inbound_list: [
    { key: 'tanggal', label: 'Tanggal' },
    { key: 'noSj', label: 'No. SJ / Dokumen' },
    { key: 'kodeBarang', label: 'Kode Barang' },
    { key: 'namaBarang', label: 'Nama Barang' },
    { key: 'qty', label: 'Qty', align: 'right', format: 'num' },
    { key: 'statusQc', label: 'Status QC' },
    { key: 'pic', label: 'PIC' },
  ],
  outbound_do: [
    { key: 'tanggalOrder', label: 'Tgl Order' },
    { key: 'noDo', label: 'No. DO' },
    { key: 'outlet', label: 'Outlet / Tujuan' },
    { key: 'ekspedisi', label: 'Ekspedisi' },
    { key: 'jumlahSku', label: 'Jml SKU', align: 'right', format: 'num' },
    { key: 'totalQty', label: 'Total Qty', align: 'right', format: 'num' },
    { key: 'status', label: 'Status' },
    { key: 'selisihHari', label: 'Selisih Hari', align: 'right', format: 'num' },
  ],
  outbound_otd: [
    { key: 'outlet', label: 'Outlet / Tujuan' },
    { key: 'totalDo', label: 'Total DO', align: 'right', format: 'num' },
    { key: 'onTime', label: 'On-Time', align: 'right', format: 'num' },
    { key: 'delay', label: 'Delay', align: 'right', format: 'num' },
    { key: 'otdPercent', label: 'OTD %', align: 'right', format: 'percent' },
  ],
  opname_list: [
    { key: 'periode', label: 'Periode' },
    { key: 'tanggalSo', label: 'Tanggal SO' },
    { key: 'kodeBarang', label: 'Kode Barang' },
    { key: 'namaBarang', label: 'Nama Barang' },
    { key: 'stokSistem', label: 'Stok Sistem', align: 'right', format: 'num' },
    { key: 'stokFisik', label: 'Stok Fisik', align: 'right', format: 'num' },
    { key: 'selisih', label: 'Selisih', align: 'right', format: 'num' },
    { key: 'statusRekonsiliasi', label: 'Status' },
    { key: 'pic', label: 'PIC Hitung' },
    { key: 'picDiscrep', label: 'PIC Discrep' },
    { key: 'picApprove', label: 'PIC Approve' },
    { key: 'alasanSelisih', label: 'Alasan Selisih' },
  ],
  opname_discrep: [
    { key: 'tanggalSo', label: 'Tanggal SO' },
    { key: 'periode', label: 'Periode' },
    { key: 'kodeBarang', label: 'Kode Barang' },
    { key: 'namaBarang', label: 'Nama Barang' },
    { key: 'statusRekonsiliasi', label: 'Status' },
    { key: 'picAwal', label: 'PIC Hitung' },
    { key: 'picDiscrep', label: 'PIC Discrep' },
    { key: 'picApprove', label: 'PIC Approve' },
    { key: 'stokFisik', label: 'Stok Fisik', align: 'right', format: 'num' },
    { key: 'stokSistem', label: 'Stok Sistem', align: 'right', format: 'num' },
    { key: 'selisih', label: 'Selisih', align: 'right', format: 'num' },
    { key: 'alasanSelisih', label: 'Alasan Selisih' },
  ],
  procurement_list: [
    { key: 'noPoSupplier', label: 'No. PO / Dokumen' },
    { key: 'tanggalPengajuan', label: 'Tanggal' },
    { key: 'supplier', label: 'Supplier' },
    { key: 'perihal', label: 'Perihal' },
    { key: 'status', label: 'Status' },
    { key: 'totalNilai', label: 'Total Nilai', align: 'right', format: 'rupiah' },
    { key: 'approvedBy', label: 'Approved By' },
  ],
  fat_buku_besar: [
    { key: 'tanggal', label: 'Tanggal' },
    { key: 'journalNo', label: 'No Jurnal' },
    { key: 'keterangan', label: 'Keterangan' },
    { key: 'memo', label: 'Memo' },
    { key: 'debit', label: 'Debit', align: 'right', format: 'rupiah' },
    { key: 'credit', label: 'Kredit', align: 'right', format: 'rupiah' },
    { key: 'saldo', label: 'Saldo', align: 'right', format: 'rupiah' },
  ],
  fat_neraca_saldo: [
    { key: 'kodeAkun', label: 'Kode' },
    { key: 'namaAkun', label: 'Akun' },
    { key: 'kategori', label: 'Kategori' },
    { key: 'normalBalance', label: 'Normal' },
    { key: 'debit', label: 'Debit', align: 'right', format: 'rupiah' },
    { key: 'credit', label: 'Kredit', align: 'right', format: 'rupiah' },
    { key: 'saldo', label: 'Saldo', align: 'right', format: 'rupiah' },
  ],
  fat_laba_rugi: [
    { key: 'kodeAkun', label: 'Kode' },
    { key: 'namaAkun', label: 'Akun' },
    { key: 'kategori', label: 'Kategori' },
    { key: 'normalBalance', label: 'Normal' },
    { key: 'debit', label: 'Debit', align: 'right', format: 'rupiah' },
    { key: 'credit', label: 'Kredit', align: 'right', format: 'rupiah' },
    { key: 'amount', label: 'Nilai', align: 'right', format: 'rupiah' },
  ],
  fat_neraca: [
    { key: 'kodeAkun', label: 'Kode' },
    { key: 'namaAkun', label: 'Akun' },
    { key: 'kategori', label: 'Kategori' },
    { key: 'normalBalance', label: 'Normal' },
    { key: 'debit', label: 'Debit', align: 'right', format: 'rupiah' },
    { key: 'credit', label: 'Kredit', align: 'right', format: 'rupiah' },
    { key: 'amount', label: 'Saldo', align: 'right', format: 'rupiah' },
  ],
  fat_aging_ar: [
    { key: 'invoiceNo', label: 'No Faktur' },
    { key: 'date', label: 'Tanggal' },
    { key: 'dueDate', label: 'Jatuh Tempo' },
    { key: 'partnerName', label: 'Customer' },
    { key: 'totalAmount', label: 'Total', align: 'right', format: 'rupiah' },
    { key: 'paidAmount', label: 'Dibayar', align: 'right', format: 'rupiah' },
    { key: 'sisaTagihan', label: 'Sisa', align: 'right', format: 'rupiah' },
    { key: 'hariLewatJatuhTempo', label: 'Hari Lewat', align: 'right', format: 'num' },
    { key: 'bucket', label: 'Bucket' },
  ],
  fat_aging_ap: [
    { key: 'invoiceNo', label: 'No Faktur' },
    { key: 'date', label: 'Tanggal' },
    { key: 'dueDate', label: 'Jatuh Tempo' },
    { key: 'partnerName', label: 'Supplier' },
    { key: 'totalAmount', label: 'Total', align: 'right', format: 'rupiah' },
    { key: 'paidAmount', label: 'Dibayar', align: 'right', format: 'rupiah' },
    { key: 'sisaTagihan', label: 'Sisa', align: 'right', format: 'rupiah' },
    { key: 'hariLewatJatuhTempo', label: 'Hari Lewat', align: 'right', format: 'num' },
    { key: 'bucket', label: 'Bucket' },
  ],
};

const STATUS_OPTIONS: Record<string, string[]> = {
  inbound_list: ['PENDING_QC', 'PASSED', 'PARTIAL', 'REJECTED'],
  outbound_do: ['DRAFT', 'PICKED', 'DISPATCHED', 'DELIVERED', 'CANCELLED'],
  opname_list: ['OPEN', 'PENDING', 'APPROVED', 'CANCELLED'],
  opname_discrep: ['DISCREPANCY', 'PENDING', 'APPROVED'],
  procurement_list: ['PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'ON_PROGRESS', 'PARTIAL', 'COMPLETED', 'CANCELLED'],
};

function ReportIcon({ name, size = 18 }: { name: ReportIconName; size?: number }) {
  const common = { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
  switch (name) {
    case 'chart':
      return <svg {...common}><path d="M4 20h16" /><path d="M7 16V9" /><path d="M12 20V5" /><path d="M17 20v-7" /></svg>;
    case 'layers':
      return <svg {...common}><path d="m12 3 8 4-8 4-8-4 8-4Z" /><path d="m4 11 8 4 8-4" /><path d="m4 15 8 4 8-4" /></svg>;
    case 'tray':
      return <svg {...common}><path d="M4 4h16v12h-5l-1 3h-4l-1-3H4V4Z" /><path d="M12 7v5" /><path d="m9 10 3 3 3-3" /></svg>;
    case 'truck':
      return <svg {...common}><path d="M3 7h11v8H3z" /><path d="M14 10h4l3 3v2h-7v-5Z" /><circle cx="8" cy="18" r="2" /><circle cx="18" cy="18" r="2" /></svg>;
    case 'clipboard':
      return <svg {...common}><path d="M9 4h6l1 2h2v14H6V6h2l1-2Z" /><path d="m9 13 2 2 4-5" /></svg>;
    case 'cart':
      return <svg {...common}><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" /><path d="M3 6h18" /><path d="M16 10a4 4 0 0 1-8 0" /></svg>;
    case 'arrows':
      return <svg {...common}><path d="M7 7 3 12l4 5" /><path d="M3 12h18" /><path d="m17 7 4 5-4 5" /></svg>;
    case 'file':
      return <svg {...common}><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z" /><path d="M14 3v5h5" /><path d="M9 13h6M9 17h6" /></svg>;
    case 'clock':
      return <svg {...common}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>;
    case 'book':
      return <svg {...common}><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" /><path d="M9 7h7M9 11h7" /></svg>;
    case 'scale':
      return <svg {...common}><path d="M12 3v18" /><path d="M5 7h14" /><path d="M5 7l-3 7a3 3 0 0 0 6 0L5 7Z" /><path d="M19 7l-3 7a3 3 0 0 0 6 0l-3-7Z" /></svg>;
  }
}

function fmtNum(n: number) {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('id-ID', { maximumFractionDigits: 3 });
}
function fmtRupiah(n: number) {
  if (!Number.isFinite(n)) return 'Rp 0';
  return `Rp ${n.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
}
function entityLabel(entity: WarehouseEntity) {
  return entity === 'EPIC' ? 'CV EPIC' : 'PT GEA';
}
function formatCell(value: unknown, format?: Col['format']) {
  if (value === null || value === undefined || value === '') return '-';
  if (format === 'rupiah') return fmtRupiah(Number(value));
  if (format === 'percent') return `${fmtNum(Number(value))}%`;
  if (format === 'num') return fmtNum(Number(value));
  return String(value);
}
function humanizeKey(key: string) {
  const spaced = key.replace(/([A-Z])/g, ' $1').trim();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}
function formatSummaryValue(key: string, value: number) {
  if (/nilai|selisih|biaya|tagihan|asset|liability|equity|revenue|cogs|expense|profit|income/i.test(key)) return fmtRupiah(Number(value) || 0);
  if (/percent|persen/i.test(key)) return `${fmtNum(Number(value) || 0)}%`;
  return fmtNum(Number(value) || 0);
}
function findCategoryForReport(key: string, groups: ReportGroup[]): string | null {
  for (const group of groups) {
    if (group.items.some((it) => it.key === key)) return group.category;
  }
  return null;
}
export default function ReportsTab({
  entity, color, busy, summaryData, detailData, activeReport, onReportChange,
  month, fromDate, toDate, allDates, onMonthChange, onFromDateChange, onToDateChange, onAllDates,
  statusFilter, onStatusChange, query, onQueryChange, kodeBarang, onKodeBarangChange, ekspedisi, onEkspedisiChange, outlet, onOutletChange, accountId, canAccessFatModule, canViewOpnameResults = false, onApplyFilters, onShow, pushToast, stockOptions,
}: {
  entity: WarehouseEntity;
  color: string;
  busy: boolean;
  summaryData: ReportsPayload | null;
  detailData: ReportsDetailPayload | null;
  activeReport: string;
  onReportChange: (key: string) => void;
  month: string;
  fromDate: string;
  toDate: string;
  allDates: boolean;
  onMonthChange: (v: string) => void;
  onFromDateChange: (v: string) => void;
  onToDateChange: (v: string) => void;
  onAllDates: () => void;
  statusFilter: string;
  onStatusChange: (v: string) => void;
  query: string;
  onQueryChange: (v: string) => void;
  kodeBarang: string;
  onKodeBarangChange: (v: string) => void;
  ekspedisi: string;
  onEkspedisiChange: (v: string) => void;
  outlet: string;
  onOutletChange: (v: string) => void;
  accountId: string;
  canAccessFatModule: boolean;
  canViewOpnameResults?: boolean;
  onApplyFilters: (filters: { month: string; from: string; to: string; allDates: boolean; status: string; q: string; kodeBarang: string; ekspedisi: string; outlet: string; accountId: string }) => void;
  onShow: () => void;
  pushToast: (tone: 'success' | 'error' | 'info' | 'warning', message: string) => void;
  stockOptions?: StockItem[];
}) {
  const [menuQ, setMenuQ] = useState('');
  const [view, setView] = useState<'categories' | 'submenus' | 'detail'>('categories');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [filterModalOpen, setFilterModalOpen] = useState(false);
  const [pendingReport, setPendingReport] = useState<(ReportItem & { category: string }) | null>(null);
  const [draftMonth, setDraftMonth] = useState(month);
  const [draftFrom, setDraftFrom] = useState(fromDate);
  const [draftTo, setDraftTo] = useState(toDate);
  const [draftAllDates, setDraftAllDates] = useState(allDates);
  const [draftStatus, setDraftStatus] = useState(statusFilter);
  const [draftQ, setDraftQ] = useState(query);
  const [draftKodeBarang, setDraftKodeBarang] = useState(kodeBarang);
  const [draftEkspedisi, setDraftEkspedisi] = useState(ekspedisi);
  const [draftOutlet, setDraftOutlet] = useState(outlet);
  const [draftAccountId, setDraftAccountId] = useState(accountId);
  const [fatAccounts, setFatAccounts] = useState<Array<{ id: number; code: string; name: string; isActive: boolean }>>([]);
  const [lastSheetUrl, setLastSheetUrl] = useState('');

  const skuOptions = useMemo<SearchableOption[]>(
    () => (stockOptions ?? []).map((s) => ({
      value: s.kodeBarang,
      label: `${s.kodeBarang} — ${s.namaBarang}`,
      subLabel: `Stok: ${s.saldo} ${s.satuan}`,
      keywords: `${s.kodeBarang} ${s.namaBarang}`,
    })),
    [stockOptions]
  );

  const menu = useMemo(() => (canAccessFatModule ? [...REPORT_MENU, FAT_REPORT_GROUP] : REPORT_MENU), [canAccessFatModule]);

  const activeItem = useMemo(() => {
    for (const group of menu) {
      const found = group.items.find((it) => it.key === activeReport);
      if (found) return found;
    }
    return menu[0].items[0];
  }, [activeReport, menu]);

  const effectiveCategory = activeCategory ?? findCategoryForReport(activeReport, menu);
  const categoryData = useMemo(
    () => menu.find((g) => g.category === activeCategory) ?? null,
    [activeCategory, menu]
  );

  const searchResults = useMemo(() => {
    const q = menuQ.trim().toLowerCase();
    if (!q) return [];
    return menu.flatMap((g) =>
      g.items
        .filter((it) => `${it.label} ${it.desc} ${g.category}`.toLowerCase().includes(q))
        .map((it) => ({ ...it, category: g.category }))
    );
  }, [menuQ, menu]);

  const summary = summaryData;
  const inbound = summary?.inbound ?? { total: 0, pendingQc: 0, passed: 0, rejected: 0, totalQty: 0 };
  const outbound = summary?.outbound ?? { totalDo: 0, dalamProses: 0, delivered: 0, otdOnTime: 0, otdDelay: 0, otdPercent: 0 };
  const opname = summary?.opname ?? { total: 0, open: 0, approved: 0, cancelled: 0, totalSelisihApproved: 0 };
  const procurement = summary?.procurement ?? { total: 0, pending: 0, approved: 0, ordered: 0, received: 0, rejected: 0 };
  const stok = summary?.stok ?? { totalSku: 0, totalQty: 0, totalNilaiFifo: 0 };

  const periodLabel = allDates
    ? 'Semua Periode'
    : fromDate || toDate
      ? `${fromDate || '(awal)'} s/d ${toDate || '(akhir)'}`
      : month || 'Semua Periode';

  const waText = [
    '*LAPORAN OPERASIONAL WMS*',
    `Entitas: ${entityLabel(entity)}`,
    `Periode: ${periodLabel}`,
    '',
    '*INBOUND & QC*',
    `- Total transaksi: ${fmtNum(inbound.total)}`,
    `- Menunggu QC: ${fmtNum(inbound.pendingQc)}`,
    `- Passed: ${fmtNum(inbound.passed)} · Rejected: ${fmtNum(inbound.rejected)}`,
    `- Total qty lolos QC: ${fmtNum(inbound.totalQty)}`,
    '',
    '*OUTBOUND DO*',
    `- Total No DO unik: ${fmtNum(outbound.totalDo)}`,
    `- Dalam proses: ${fmtNum(outbound.dalamProses)} · Delivered: ${fmtNum(outbound.delivered)}`,
    `- KPI OTD: ${fmtNum(outbound.otdPercent)}% (${fmtNum(outbound.otdOnTime)} on-time · ${fmtNum(outbound.otdDelay)} delay)`,
    '',
    '*STOCK OPNAME*',
    `- Total: ${fmtNum(opname.total)} · Open: ${fmtNum(opname.open)} · Approved: ${fmtNum(opname.approved)} · Cancelled: ${fmtNum(opname.cancelled)}`,
    `- Total selisih approved: ${opname.totalSelisihApproved === null || opname.totalSelisihApproved === undefined ? '(terbatas)' : fmtNum(Number(opname.totalSelisihApproved))}`,
    '',
    '*PROCUREMENT*',
    `- Total dokumen: ${fmtNum(procurement.total)} · Menunggu approval: ${fmtNum(procurement.pending)}`,
    `- Approved: ${fmtNum(procurement.approved)} · Ordered: ${fmtNum(procurement.ordered)} · Received: ${fmtNum(procurement.received)} · Rejected: ${fmtNum(procurement.rejected)}`,
    '',
    '*VALUASI STOK (FIFO)*',
    `- Total nilai FIFO: ${fmtRupiah(stok.totalNilaiFifo)}`,
    `- Total SKU: ${fmtNum(stok.totalSku)} · Total qty: ${fmtNum(stok.totalQty)}`,
  ].join('\n');

  const waMessage = lastSheetUrl
    ? `${waText}\n\nLink Google Sheets: ${lastSheetUrl}`
    : waText;

  const detailRows = detailData?.rows ?? [];
  const baseColumns: Col[] = REPORT_COLUMNS[activeReport] ?? (detailRows[0] ? Object.keys(detailRows[0]).map((k) => ({ key: k, label: humanizeKey(k) })) : []);
  const columns: Col[] = ((activeReport === 'opname_list' || activeReport === 'opname_discrep') && !canViewOpnameResults)
    ? baseColumns.filter((c) => !['stokSistem', 'selisih', 'alasanSelisih'].includes(c.key))
    : baseColumns;
  const statusOptions = STATUS_OPTIONS[activeReport] ?? [];
  const pendingKey = pendingReport?.key ?? '';
  const pendingStatusOptions = STATUS_OPTIONS[pendingKey] ?? [];

  const selectedFatAccount = fatAccounts.find((a) => String(a.id) === accountId);
  const activeChips = [
    entityLabel(entity),
    periodLabel,
    activeReport === 'kartu_stok' && kodeBarang ? `SKU: ${kodeBarang}` : null,
    outlet ? `Outlet: ${outlet}` : null,
    ekspedisi ? `Ekspedisi: ${ekspedisi}` : null,
    accountId ? `Akun: ${selectedFatAccount ? `${selectedFatAccount.code} — ${selectedFatAccount.name}` : accountId}` : null,
    statusFilter ? `Status: ${statusFilter}` : null,
    query ? `Cari: ${query}` : null,
  ].filter((c): c is string => Boolean(c));

  const fatAccountOptions = useMemo<SearchableOption[]>(
    () => fatAccounts.filter((a) => a.isActive).map((a) => ({ value: String(a.id), label: `${a.code} — ${a.name}`, keywords: `${a.code} ${a.name}` })),
    [fatAccounts]
  );

  async function loadFatAccounts() {
    if (fatAccounts.length > 0) return;
    try {
      const res = await fetch(`/api/warehouse/${entity.toLowerCase()}/fat/accounts`, { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok) setFatAccounts(json.rows ?? []);
    } catch {
      // non-blocking
    }
  }

  function initDrafts() {
    setDraftMonth(month);
    setDraftFrom(fromDate);
    setDraftTo(toDate);
    setDraftAllDates(allDates);
    setDraftStatus(statusFilter);
    setDraftQ(query);
    setDraftKodeBarang(kodeBarang);
    setDraftEkspedisi(ekspedisi);
    setDraftOutlet(outlet);
    setDraftAccountId(accountId);
  }

  function openFilterForReport(item: ReportItem, category: string) {
    initDrafts();
    if (item.key.startsWith('fat_')) void loadFatAccounts();
    setPendingReport({ ...item, category });
    setFilterModalOpen(true);
  }

  function openFilterForActive() {
    initDrafts();
    if (activeReport.startsWith('fat_')) void loadFatAccounts();
    setPendingReport({ ...activeItem, category: effectiveCategory || '' });
    setFilterModalOpen(true);
  }

  function confirmFilterModal() {
    if (!pendingReport) return;
    // Ganti laporan dulu (reset default), lalu terapkan draft filter sebagai nilai final.
    if (pendingReport.key !== activeReport) onReportChange(pendingReport.key);
    onApplyFilters({
      month: draftMonth,
      from: draftFrom,
      to: draftTo,
      allDates: draftAllDates,
      status: draftStatus,
      q: draftQ,
      kodeBarang: draftKodeBarang,
      ekspedisi: draftEkspedisi,
      outlet: draftOutlet,
      accountId: draftAccountId,
    });
    setActiveCategory(pendingReport.category);
    setFilterModalOpen(false);
    setView('detail');
  }

  function exportSummaryCsv() {
    downloadCsv(
      `laporan_summary_${entity.toLowerCase()}_${allDates ? 'semua' : `${fromDate || month}_sd_${toDate || month}`}.csv`,
      ['Modul', 'Metrik', 'Nilai'],
      [
        ['Periode', 'Label', periodLabel],
        ['Inbound', 'Total transaksi', inbound.total],
        ['Inbound', 'Pending QC', inbound.pendingQc],
        ['Inbound', 'Passed', inbound.passed],
        ['Inbound', 'Rejected', inbound.rejected],
        ['Inbound', 'Total qty lolos QC', inbound.totalQty],
        ['Outbound', 'Total No DO unik', outbound.totalDo],
        ['Outbound', 'Dalam proses', outbound.dalamProses],
        ['Outbound', 'Delivered', outbound.delivered],
        ['Outbound', 'OTD on-time', outbound.otdOnTime],
        ['Outbound', 'OTD delay', outbound.otdDelay],
        ['Outbound', 'OTD percent', outbound.otdPercent],
        ['Opname', 'Total', opname.total],
        ['Opname', 'Open', opname.open],
        ['Opname', 'Approved', opname.approved],
        ['Opname', 'Cancelled', opname.cancelled],
        ['Opname', 'Total selisih approved', opname.totalSelisihApproved ?? ''],
        ['Procurement', 'Total', procurement.total],
        ['Procurement', 'Pending approval', procurement.pending],
        ['Procurement', 'Approved', procurement.approved],
        ['Procurement', 'Ordered', procurement.ordered],
        ['Procurement', 'Received', procurement.received],
        ['Procurement', 'Rejected', procurement.rejected],
        ['Stok FIFO', 'Total SKU', stok.totalSku],
        ['Stok FIFO', 'Total qty', stok.totalQty],
        ['Stok FIFO', 'Total nilai FIFO', stok.totalNilaiFifo],
      ]
    );
    pushToast('success', 'Export CSV ringkasan berhasil diunduh.');
  }

  function exportDetailCsv() {
    if (columns.length === 0) {
      pushToast('info', 'Belum ada data untuk diekspor.');
      return;
    }
    downloadCsv(
      `laporan_${activeReport}_${entity.toLowerCase()}.csv`,
      columns.map((c) => c.label),
      detailRows.map((r) => columns.map((c) => formatCell(r[c.key], c.format)))
    );
    pushToast('success', 'Export CSV laporan berhasil diunduh.');
  }

  function exportExcel() {
    const wb = XLSX.utils.book_new();
    if (activeReport === 'summary') {
      const aoa: Array<Array<string | number>> = [
        ['LAPORAN OPERASIONAL WMS'],
        ['Entitas', entityLabel(entity)],
        ['Periode', periodLabel],
        [],
        ['Modul', 'Metrik', 'Nilai'],
        ['Inbound', 'Total transaksi', inbound.total],
        ['Inbound', 'Pending QC', inbound.pendingQc],
        ['Inbound', 'Passed', inbound.passed],
        ['Inbound', 'Rejected', inbound.rejected],
        ['Inbound', 'Total qty lolos QC', inbound.totalQty],
        ['Outbound', 'Total No DO unik', outbound.totalDo],
        ['Outbound', 'Dalam proses', outbound.dalamProses],
        ['Outbound', 'Delivered', outbound.delivered],
        ['Outbound', 'OTD on-time', outbound.otdOnTime],
        ['Outbound', 'OTD delay', outbound.otdDelay],
        ['Outbound', 'OTD percent', outbound.otdPercent],
        ['Opname', 'Total', opname.total],
        ['Opname', 'Open', opname.open],
        ['Opname', 'Approved', opname.approved],
        ['Opname', 'Cancelled', opname.cancelled],
        ['Opname', 'Total selisih approved', opname.totalSelisihApproved ?? ''],
        ['Procurement', 'Total', procurement.total],
        ['Procurement', 'Pending approval', procurement.pending],
        ['Procurement', 'Approved', procurement.approved],
        ['Procurement', 'Ordered', procurement.ordered],
        ['Procurement', 'Received', procurement.received],
        ['Procurement', 'Rejected', procurement.rejected],
        ['Stok FIFO', 'Total SKU', stok.totalSku],
        ['Stok FIFO', 'Total qty', stok.totalQty],
        ['Stok FIFO', 'Total nilai FIFO', stok.totalNilaiFifo],
      ];
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      XLSX.utils.book_append_sheet(wb, ws, 'Ringkasan');
      XLSX.writeFile(wb, `laporan_summary_${entity.toLowerCase()}.xlsx`);
    } else {
      if (columns.length === 0) {
        pushToast('info', 'Belum ada data untuk diekspor.');
        return;
      }
      const header = columns.map((c) => c.label);
      const data = detailRows.map((r) => columns.map((c) => {
        const v = r[c.key];
        if (c.format === 'num' || c.format === 'rupiah' || c.format === 'percent') return Number(v) || 0;
        return v === null || v === undefined ? '' : String(v);
      }));
      const ws = XLSX.utils.aoa_to_sheet([header, ...data]);
      const sheetName = (activeItem.label.replace(/[\[\]:*?\/\\]/g, ' ').trim() || 'Laporan').slice(0, 31);
      XLSX.utils.book_append_sheet(wb, ws, sheetName);
      XLSX.writeFile(wb, `laporan_${activeReport}_${entity.toLowerCase()}.xlsx`);
    }
    pushToast('success', 'Export Excel (.xlsx) berhasil diunduh.');
  }

  async function copyWhatsApp() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(waMessage);
      } else {
        const ta = document.createElement('textarea');
        ta.value = waMessage;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      pushToast('success', 'Laporan WhatsApp disalin ke clipboard.');
    } catch {
      pushToast('error', 'Gagal menyalin laporan WhatsApp.');
    }
  }

  async function sendWhatsApp() {
    const outcome = await shareOrOpenWa({
      title: 'Laporan Operasional WMS',
      text: waMessage,
    });
    if (outcome === 'copied') {
      pushToast('info', 'Pesan terlalu panjang; disalin ke clipboard. Tempel di WhatsApp.');
    } else if (outcome === 'blocked') {
      pushToast('error', 'Tidak dapat membuka WhatsApp otomatis. Salin pesan secara manual.');
    }
  }

  return (
    <section style={{ marginTop: 14 }}>
      <style>{`
        @media print {
          .no-print, .reports-breadcrumb, .reports-params, .reports-actions, .reports-chips { display: none !important; }
          .wms-shell-sidebar, .wms-shell-topbar { display: none !important; }
          .wms-shell-main { margin-left: 0 !important; }
          .wms-shell-content { padding: 0 !important; }
          body { background: var(--surface) !important; }
          .report-card { break-inside: avoid; }
        }
      `}</style>

      <div className="reports-breadcrumb no-print" style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}>
        {view !== 'categories' && (
          <button type="button" style={buttonGhost} onClick={() => setView(view === 'detail' ? 'submenus' : 'categories')}>← Kembali</button>
        )}
        <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-main)' }}>
          Pusat Laporan
          {view !== 'categories' && effectiveCategory ? ` / ${effectiveCategory}` : ''}
          {view === 'detail' ? ` / ${activeItem.label}` : ''}
        </div>
        <span style={{ fontSize: 10, fontWeight: 800, color, background: 'var(--surface)7ed', border: '1px solid var(--brand-border)', borderRadius: 999, padding: '2px 8px' }}>{entityLabel(entity)}</span>
      </div>

      {view === 'categories' && (
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={panel}>
            <input style={inputStyle} value={menuQ} onChange={(e) => setMenuQ(e.target.value)} placeholder="Cari laporan..." />
          </div>

          {menuQ.trim() ? (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
              {searchResults.map((r) => (
                <button
                  key={r.key}
                  type="button"
                  onClick={() => openFilterForReport(r, r.category)}
                  style={{ ...panel, textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 6, border: '1px solid rgba(226,232,240,0.9)' }}
                >
                  <span style={iconBox(color)}><ReportIcon name={REPORT_ICONS[r.key] || 'file'} size={20} /></span>
                  <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{r.label}</div>
                  <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{r.desc}</div>
                  <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--text-subtle)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>{r.category}</div>
                </button>
              ))}
              {searchResults.length === 0 && <div style={{ ...panel, color: 'var(--text-subtle)', fontSize: 13 }}>Laporan tidak ditemukan.</div>}
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 12 }}>
              {menu.map((group) => {
                const meta = CATEGORY_META[group.category] ?? { icon: 'file' as ReportIconName, description: '' };
                return (
                  <button
                    key={group.category}
                    type="button"
                    onClick={() => { setActiveCategory(group.category); setMenuQ(''); setView('submenus'); }}
                    style={{ ...panel, textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 8, border: '1px solid rgba(226,232,240,0.9)' }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'flex-start' }}>
                      <span style={iconBox(color)}><ReportIcon name={meta.icon} size={20} /></span>
                      <span style={{ fontSize: 10, fontWeight: 800, color: 'var(--text-muted)', background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', borderRadius: 999, padding: '2px 8px' }}>{group.items.length} laporan</span>
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{group.category}</div>
                    <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{meta.description}</div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {view === 'submenus' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: 12 }}>
          {categoryData?.items.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => openFilterForReport(item, activeCategory || '')}
              style={{ ...panel, textAlign: 'left', cursor: 'pointer', display: 'grid', gap: 6, border: '1px solid rgba(226,232,240,0.9)' }}
            >
              <span style={iconBox(color)}><ReportIcon name={REPORT_ICONS[item.key] || 'file'} size={20} /></span>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--text-main)' }}>{item.label}</div>
              <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{item.desc}</div>
            </button>
          ))}
          {!categoryData && <div style={{ ...panel, color: 'var(--text-subtle)', fontSize: 13 }}>Pilih kategori terlebih dahulu.</div>}
        </div>
      )}

      {view === 'detail' && (
        <div style={{ display: 'grid', gap: 12 }}>
          <div style={panel}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-main)' }}>{activeItem.label}</div>
                <div style={{ fontSize: 12, color: 'var(--text-subtle)', marginTop: 2 }}>{activeItem.desc}</div>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600 }}>{entityLabel(entity)} · {periodLabel}</div>
            </div>

            <div className="reports-chips" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 10 }}>
              {activeChips.map((c, idx) => (
                <span key={`${c}-${idx}`} style={chipStyle}>{c}</span>
              ))}
              <button type="button" style={{ ...buttonGhost, minHeight: 30, padding: '4px 10px', fontSize: 12 }} onClick={openFilterForActive}>Ubah Filter</button>
            </div>

            <div className="reports-actions" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
              <button type="button" style={buttonGhost} onClick={activeReport === 'summary' ? exportSummaryCsv : exportDetailCsv} disabled={busy || (activeReport === 'summary' ? !summaryData : !detailData)}>Export CSV</button>
              <button type="button" style={buttonGhost} onClick={exportExcel} disabled={busy || (activeReport === 'summary' ? !summaryData : !detailData)}>Export Excel (.xlsx)</button>
              <ExportGsheetButton
                entity={entity}
                report={activeReport}
                filters={{ month, from: fromDate, to: toDate, allDates, status: statusFilter, q: query, kodeBarang, ekspedisi, outlet, accountId }}
                disabled={busy || (activeReport === 'summary' ? !summaryData : !detailData)}
                style={buttonGhost}
                onToast={pushToast}
                onExported={(res) => setLastSheetUrl(res.url)}
              />
              <button type="button" style={buttonGhost} onClick={() => window.print()} disabled={busy}>Cetak / PDF</button>
              <button type="button" style={buttonGhost} onClick={onShow} disabled={busy}>Muat Ulang</button>
              {activeReport === 'summary' && (
                <>
                  <button type="button" style={buttonGhost} onClick={() => void copyWhatsApp()} disabled={busy || !summaryData}>Salin WhatsApp</button>
                  <button type="button" style={buttonGhost} onClick={() => void sendWhatsApp()} disabled={busy || !summaryData}>Kirim WA</button>
                </>
              )}
            </div>
          </div>

          <div style={panel}>
            {activeReport === 'summary' ? (
              summaryData ? (
                <div style={{ ...kpiGrid, gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                  <KpiCard label="VALUASI STOK (FIFO)" value={fmtRupiah(stok.totalNilaiFifo)} sub={`${fmtNum(stok.totalSku)} SKU · ${fmtNum(stok.totalQty)} unit`} accent="var(--success)" />
                  <KpiCard label="INBOUND & QC" value={fmtNum(inbound.total)} sub={`${fmtNum(inbound.pendingQc)} menunggu QC · ${fmtNum(inbound.passed)} passed · ${fmtNum(inbound.rejected)} rejected`} accent="#D97706" />
                  <KpiCard label="OUTBOUND DO" value={fmtNum(outbound.totalDo)} sub={`KPI OTD ${fmtNum(outbound.otdPercent)}% · ${fmtNum(outbound.otdOnTime)} on-time · ${fmtNum(outbound.otdDelay)} delay`} accent="#0B419C" />
                  <KpiCard label="STOCK OPNAME" value={fmtNum(opname.approved)} sub={`approved · ${opname.totalSelisihApproved === null || opname.totalSelisihApproved === undefined ? 'selisih terbatas' : `selisih ${fmtNum(Number(opname.totalSelisihApproved))}`} · ${fmtNum(opname.open)} open`} accent="#7C3AED" />
                  <KpiCard label="PROCUREMENT" value={fmtNum(procurement.total)} sub={`${fmtNum(procurement.pending)} menunggu approval · ${fmtNum(procurement.approved)} approved`} accent="#D97706" />
                </div>
              ) : <Empty text={busy ? 'Memuat ringkasan...' : 'Belum ada data ringkasan.'} />
            ) : detailData ? (
              <div style={{ display: 'grid', gap: 12 }}>
                {activeReport === 'kartu_stok' && (
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', padding: '8px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)', fontSize: 12, color: 'var(--text-muted)' }}>
                    <span>Saldo Awal: <b style={{ color: 'var(--text-main)' }}>{fmtNum(Number(detailData.summary?.saldoAwal ?? 0))}</b></span>
                    <span>Saldo Akhir: <b style={{ color: 'var(--text-main)' }}>{fmtNum(Number(detailData.summary?.saldoAkhir ?? 0))}</b></span>
                  </div>
                )}
                {activeReport.startsWith('fat_') && detailData.summary && Object.keys(detailData.summary).length > 0 && (
                  <div style={{ ...kpiGrid, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                    {Object.entries(detailData.summary).map(([key, value]) => (
                      <KpiCard
                        key={key}
                        label={humanizeKey(key).toUpperCase()}
                        value={key === 'isBalanced' ? (Number(value) > 0 ? 'BALANCED' : 'TIDAK BALANCE') : formatSummaryValue(key, Number(value))}
                        accent={key === 'isBalanced' ? (Number(value) > 0 ? 'var(--success)' : 'var(--danger)') : /netIncome|profit/i.test(key) ? 'var(--success)' : '#0B419C'}
                      />
                    ))}
                  </div>
                )}
                <div style={{ overflowX: 'auto', border: '1px solid var(--border-subtle)', borderRadius: 10 }}>
                  <table style={tableStyle}>
                    <thead>
                      <tr>{columns.map((c) => <th key={c.key} style={{ ...th, textAlign: c.align || 'left' }}>{c.label}</th>)}</tr>
                    </thead>
                    <tbody>
                      {detailRows.length === 0 ? (
                        <tr><td style={td} colSpan={Math.max(1, columns.length)}><span style={{ color: 'var(--text-subtle)' }}>{detailData.message || 'Tidak ada data pada filter ini.'}</span></td></tr>
                      ) : detailRows.map((r, idx) => (
                        <tr key={idx}>
                          {columns.map((c) => (
                            <td key={c.key} style={c.align === 'right' ? numTd : { ...td, whiteSpace: 'normal' }}>{formatCell(r[c.key], c.format)}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div style={{ fontSize: 11, color: 'var(--text-subtle)' }}>{detailRows.length} baris ditampilkan (maks 500).</div>
                {!activeReport.startsWith('fat_') && detailData.summary && Object.keys(detailData.summary).length > 0 && (
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {Object.entries(detailData.summary).map(([key, value]) => (
                      <div key={key} style={{ padding: '8px 12px', border: '1px solid var(--border-subtle)', borderRadius: 10, background: 'var(--surface-muted)', minWidth: 140 }}>
                        <div style={{ fontSize: 10, color: 'var(--text-subtle)', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em' }}>{humanizeKey(key)}</div>
                        <div style={{ marginTop: 3, fontSize: 14, fontWeight: 800, color: 'var(--text-main)', fontVariantNumeric: 'tabular-nums' }}>{formatSummaryValue(key, value)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : <Empty text={busy ? 'Memuat laporan...' : 'Pilih parameter lalu tekan Tampilkan.'} />}
          </div>
        </div>
      )}

      <DialogModal
        open={filterModalOpen}
        title={pendingReport ? `Parameter Laporan: ${pendingReport.label}` : 'Parameter Laporan'}
        description={pendingReport?.desc}
        cancelLabel="Batal"
        confirmLabel="Tampilkan Laporan"
        onClose={() => setFilterModalOpen(false)}
        onConfirm={confirmFilterModal}
        busy={busy}
        maxWidth={820}
      >
        <div style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <label style={filterLabel}>
              Bulan
              <input style={{ ...inputStyle, width: 150 }} type="month" value={draftMonth} onChange={(e) => { setDraftMonth(e.target.value); setDraftAllDates(false); }} />
            </label>
            <label style={filterLabel}>
              Dari
              <input style={{ ...inputStyle, width: 145 }} type="date" value={draftFrom} onChange={(e) => { setDraftFrom(e.target.value); setDraftAllDates(false); }} />
            </label>
            <label style={filterLabel}>
              Sampai
              <input style={{ ...inputStyle, width: 145 }} type="date" value={draftTo} onChange={(e) => { setDraftTo(e.target.value); setDraftAllDates(false); }} />
            </label>
            <button type="button" style={{ ...buttonGhost, ...(draftAllDates ? { borderColor: color, color, background: 'var(--surface)7ed' } : {}) }} onClick={() => setDraftAllDates(true)} disabled={busy}>Semua Periode</button>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            {pendingKey === 'kartu_stok' && (
              <label style={{ ...filterLabel, flex: 1, minWidth: 220 }}>
                Kode Barang
                <SearchableSelect value={draftKodeBarang} onChange={setDraftKodeBarang} options={skuOptions} placeholder="Cari kode / nama barang..." allowManual={false} emptyText="Produk tidak ditemukan" />
              </label>
            )}
            {(pendingKey === 'outbound_do' || pendingKey === 'outbound_otd') && (
              <label style={{ ...filterLabel, flex: 1, minWidth: 200 }}>
                Outlet
                <input style={inputStyle} value={draftOutlet} onChange={(e) => setDraftOutlet(e.target.value)} placeholder="Cari kode / nama outlet..." />
              </label>
            )}
            {pendingKey === 'outbound_do' && (
              <label style={{ ...filterLabel, minWidth: 180 }}>
                Ekspedisi
                <input style={inputStyle} value={draftEkspedisi} onChange={(e) => setDraftEkspedisi(e.target.value)} placeholder="Contoh: JNE" />
              </label>
            )}
            {pendingKey === 'fat_buku_besar' && (
              <label style={{ ...filterLabel, flex: 1, minWidth: 240 }}>
                Akun FAT
                <SearchableSelect value={draftAccountId} onChange={setDraftAccountId} options={fatAccountOptions} placeholder="Cari kode / nama akun..." allowManual={false} emptyText="Akun tidak ditemukan" />
              </label>
            )}
            {pendingStatusOptions.length > 0 && (
              <label style={filterLabel}>
                Status
                <select style={{ ...inputStyle, width: 170 }} value={draftStatus} onChange={(e) => setDraftStatus(e.target.value)}>
                  <option value="">Semua Status</option>
                  {pendingStatusOptions.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
            )}
            {pendingKey && pendingKey !== 'summary' && pendingKey !== 'kartu_stok' && !pendingKey.startsWith('fat_') && (
              <label style={{ ...filterLabel, flex: 1, minWidth: 180 }}>
                Pencarian
                <input style={inputStyle} value={draftQ} onChange={(e) => setDraftQ(e.target.value)} placeholder="Cari kode / nama / outlet..." />
              </label>
            )}
          </div>
        </div>
      </DialogModal>
    </section>
  );
}

function KpiCard({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent: string }) {
  return (
    <div style={{ ...panel, padding: '14px 16px', minWidth: 0 }} className="report-card">
      <div style={{ fontSize: 11, letterSpacing: '0.05em', color: 'var(--text-subtle)', fontWeight: 700 }}>{label}</div>
      <div style={{ marginTop: 6, fontSize: 24, fontWeight: 800, color: accent, lineHeight: 1.15, fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>{value}</div>
      {sub ? <div style={{ marginTop: 4, fontSize: 11, color: 'var(--text-subtle)', fontWeight: 600 }}>{sub}</div> : null}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <div style={{ padding: '24px 8px', textAlign: 'center', color: 'var(--text-subtle)', fontSize: 13 }}>{text}</div>;
}

const filterLabel: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 };
const numTd: React.CSSProperties = { ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' };
const chipStyle: React.CSSProperties = { display: 'inline-block', padding: '3px 9px', borderRadius: 999, fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)' };
function iconBox(color: string): React.CSSProperties {
  return { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 38, height: 38, borderRadius: 10, background: 'var(--surface-muted)', border: '1px solid var(--border-subtle)', color };
}
