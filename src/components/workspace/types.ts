export type WarehouseEntity = 'EPIC' | 'GEA';

export type WorkspaceUser = {
  id: number;
  username: string;
  namaLengkap: string;
  role: string;
  warehouseScope?: string;
};

export type WorkspaceTabKey = 'dashboard' | 'planning' | 'stok' | 'inbound' | 'outbound' | 'opname' | 'procurement' | 'reports' | 'fat';

export type StockItem = {
  kodeBarang: string;
  namaBarang: string;
  kategori?: string | null;
  satuan: string;
  stokAwal: number;
  stokMasuk: number;
  stokKeluar: number;
  sisa: number;
  saldo: number; // alias sisa (kompatibilitas)
  minStok: number;
  hppSatuan?: number;
  nilaiSisaFifo?: number;
  avgCostFifo?: number;
  penyesuaianOpname?: number;
  status: 'AMAN' | 'MENIPIS' | 'HABIS' | 'MINUS';
  aktif: boolean;
};

export type WorkspaceSummary = {
  totalSkuAktif: number;
  jumlahMinus?: number;
  jumlahMenipis: number;
  jumlahHabis: number;
  totalDoBulanBerjalan: number;
  totalInboundBulanBerjalan: number;
  totalSisaStok: number;
  totalNilaiSisaStok: number;
  totalNilaiSisaStokFifo?: number;
  totalStokMasuk: number;
  totalNilaiStokMasuk: number;
  totalPenyesuaianOpname?: number;
  pendingQcCount?: number;
  activeDoCount?: number;
  openOpnameCount?: number;
};

export type InboundItem = {
  id: number;
  tanggal: string;
  noDokumen: string;
  supplier: string | null;
  kodeBarang: string;
  namaBarang: string | null;
  qtyDiterima: number;
  qtyLolosQc: number;
  qtyReject: number;
  statusQc: string;
  pic: string | null;
  catatan: string | null;
  pengajuanId: number | null;
  pengajuanItemId: number | null;
  qtyTarget: number | null;
  hargaSatuan: number;
};

export type InboundCounts = {
  PENDING_QC: number;
  PENDING_PUTAWAY?: number;
  PASSED: number;
  PARTIAL: number;
  REJECTED: number;
  PUTAWAY_QUEUE?: number;
  KARANTINA?: number;
  ALL: number;
};

export type InboundKpi = {
  pendingQc: number;
  totalLolosQc: number;
  totalReject: number;
  totalSupplier: number;
};

export type OutboundItem = {
  id: number;
  noDo: string;
  tanggalOrder: string;
  kodeOutlet: string;
  namaOutlet: string | null;
  kodeBarang: string;
  namaBarang: string | null;
  qty: number;
  status: string;
  leadTimeHari: number | null;
  selisihHari: number | null;
  noResi: string | null;
  tglAktualTiba: string | null;
  tanggalPick?: string | null;
  tanggalDispatch?: string | null;
  ekspedisi?: string | null;
  buktiResiUrl?: string | null;
};

export type OutboundCounts = {
  DRAFT: number;
  PICKED: number;
  DISPATCHED: number;
  DELIVERED: number;
  CANCELLED: number;
  ALL: number;
};

export type OutboundKpi = {
  totalOrder: number;
  dalamProses: number;
  sudahTerkirim: number;
  otdOnTime: number;
  otdDelay: number;
  otdPercent: number;
  selesai?: number;
  aktif?: number;
  persenSelesai?: number;
  tepatWaktu?: number;
  terlambat?: number;
};

export type OutboundPagination = {
  page: number;
  pageSize: number;
  totalGroups: number;
  totalPages: number;
};

export type OutboundSyncChangedRow = {
  noDo: string;
  sku: string;
  tanggal: string;
  status: string;
  qtyDb: number | null;
  qtySheet: number;
  outletDb: string;
  outletSheet: string;
  action: 'manual_review';
  message: string;
};

export type OutboundSyncMissingRow = {
  id: number;
  noDo: string;
  sku: string;
  tanggal: string;
  qty: number | null;
  status: string;
  outlet: string;
};

export type OutboundSyncWarnings = {
  syncedAt?: string | null;
  changedCount: number;
  missingCount: number;
  changed: OutboundSyncChangedRow[];
  missingInSheet: OutboundSyncMissingRow[];
};

export type OpnameItem = {
  id: number;
  periode: string;
  tanggalSo: string;
  kodeBarang: string;
  namaBarang: string | null;
  stokSistem: number | null;
  stokFisik: number | null;
  selisih: number | null;
  statusRekonsiliasi: string;
  isCounted: boolean;
  hasDiscrepancy?: boolean;
  alasanSelisih: string | null;
  pic: string | null;
  picDiscrep?: string | null;
  tanggalDiscrep?: string | null;
  picApprove?: string | null;
  tanggalApprove?: string | null;
};

export type OpnameCounts = {
  OPEN: number;
  PENDING: number;
  DISCREPANCY: number;
  APPROVED: number;
  REJECTED: number;
  CANCELLED: number;
  ALL: number;
  totalAll: number;
  totalOpen: number;
  totalPending: number;
  totalDiscrepancy: number;
  totalApproved: number;
  totalRejected: number;
  totalCancelled: number;
};

export type OpnameKpi = {
  totalOpname: number;
  openCount: number;
  pendingCount: number;
  discrepCount: number;
  approvedCount: number;
  totalSelisihApproved: number | null;
};

export type OpnamePagination = {
  page: number;
  pageSize: number;
  totalRows: number;
  totalPages: number;
};

export type ReportsPayload = {
  ok: boolean;
  entity: WarehouseEntity;
  period: { month: string | null; from: string | null; to: string | null; allDates: boolean };
  inbound: { total: number; pendingQc: number; passed: number; rejected: number; totalQty: number };
  outbound: { totalDo: number; dalamProses: number; delivered: number; otdOnTime: number; otdDelay: number; otdPercent: number };
  opname: { total: number; open: number; approved: number; cancelled: number; totalSelisihApproved: number };
  procurement: { total: number; pending: number; approved: number; ordered: number; received: number; rejected: number };
  stok: { totalSku: number; totalQty: number; totalNilaiFifo: number };
};

export type ReportsDetailPayload = {
  ok: boolean;
  entity: WarehouseEntity;
  report: string;
  filters: { month: string | null; from: string | null; to: string | null; allDates: boolean; status: string | null; q: string };
  rows: Array<Record<string, unknown>>;
  summary: Record<string, number>;
  message?: string;
};

export type ProcurementLineItem = {
  id: number;
  pengajuanId: number;
  kodeBarang: string;
  namaBarang: string | null;
  qtyOrder: number;
  qtyTerealisasi: number;
  hargaSatuan: number;
  totalNilai: number;
};

export type ProcurementItem = {
  id: number;
  noPoSupplier: string;
  tanggalPengajuan: string;
  supplier: string | null;
  kodeBarang: string;
  namaBarang: string | null;
  qtyOrder: number;
  qtyTerealisasi: number;
  estimasiTiba: string | null;
  perihal: string | null;
  hargaSatuan: number;
  totalNilai: number;
  status: string;
  approvedBy: string | null;
  approvedAt: string | null;
  alasanTolak: string | null;
  jenisDokumen: 'TANPA_KESEPAKATAN' | 'DENGAN_KESEPAKATAN' | string;
  pihakKeduaNama: string | null;
  pihakKeduaJabatan: string | null;
  dpNominal: number;
  lamaPengerjaanHari: number | null;
  dendaPerUnit: number;
  catatanKesepakatan: string | null;
  linkDrivePdf: string | null;
  catatan: string | null;
  pihakPertamaNama?: string | null;
  pihakPertamaJabatan?: string | null;
  persenDp?: number;
  tanggalJatuhTempo?: string | null;
  ttdPihakPertama?: string | null;
  ttdPihakKedua?: string | null;
  catatanTambahan?: string | null;
  items: ProcurementLineItem[];
  itemCount: number;
  totalQty: number;
};

export type DashboardOutflowMonth = {
  bulan: string;
  bulanKe: number;
  periode: string;
  qty: number;
  nilai: number;
};

export type DashboardAccuracyMonth = {
  bulan: string;
  bulanKe: number;
  periode: string;
  akurasi: number | null;
};

export type DashboardAnalyticsPayload = {
  ok: boolean;
  entity: WarehouseEntity;
  year: number;
  inboundPembelian: { totalQty: number; totalNilai: number };
  outboundPengeluaran: { totalQty: number; totalNilai: number };
  outboundBulanan: DashboardOutflowMonth[];
  stockOpnameAccuracy: number | null;
  stockOpnameBulanan: DashboardAccuracyMonth[];
  stockAvailable?: {
    totalSisaStok: number;
    totalQtyProyeksi: number;
    persen: number | null;
    persenAktual: number | null;
  };
};

export type PlanningRecommendation = 'ORDER NOW' | 'MONITOR' | 'AMAN';

export type PlanningRow = {
  kodeBarang: string;
  namaBarang: string;
  kategori: string | null;
  satuan: string;
  sisaStok: number;
  minStok: number;
  totalOut30: number;
  avgDailyDemand: number;
  leadTimeHari: number;
  safetyStock: number;
  rop: number;
  roq: number;
  rekomendasi: PlanningRecommendation;
};

export type PlanningPayload = {
  ok: boolean;
  entity: WarehouseEntity;
  generatedAt: string;
  asOfDate: string;
  demandWindow: { from: string; to: string; days: number };
  leadTimeHari: number;
  leadTimeSource: 'query' | 'pengajuan_order' | 'default' | string;
  summary: { totalSku: number; orderNow: number; monitor: number; aman: number };
  rows: PlanningRow[];
};

export type ProjectionRow = {
  id: number;
  periode: string;
  kodeBarang: string;
  namaBarang: string | null;
  satuan: string | null;
  qtyProyeksi: number;
  sisaStok: number;
  coveragePercent: number | null;
  catatan: string | null;
  updatedBy: string | null;
  updatedAt: string | null;
};

export type ProjectionPayload = {
  ok: boolean;
  entity: WarehouseEntity;
  periode: string;
  totalSisaStok: number;
  totalQtyProyeksi: number;
  stockAvailablePercent: number | null;
  stockAvailableActualPercent: number | null;
  rows: ProjectionRow[];
};

export type ToastTone = 'success' | 'error' | 'info' | 'warning';

export type FifoRemainingLayerView = {
  tanggal: string;
  noDokumen: string | null;
  qtySisa: number;
  hargaSatuan: number;
  nilai: number;
  isFallbackHpp: boolean;
};

export type LedgerFifoSummary = {
  remainingLayers: FifoRemainingLayerView[];
  totalNilaiSisaFifo: number;
  avgCostFifo: number;
  fallbackHppUsed: boolean;
};

export type LedgerRow = {
  id: string;
  tanggal: string;
  noDokumen: string;
  jenis: 'INBOUND' | 'OUTBOUND' | 'PENYESUAIAN';
  keterangan: string;
  qtyMasuk: number;
  qtyKeluar: number;
  saldoBerjalan: number;
  status: string;
  pic: string | null;
  nilaiFifo?: number;
};

export type LedgerPayload = {
  ok: boolean;
  error?: string;
  sku?: { kodeBarang: string; namaBarang: string; kategori: string | null; satuan: string; minStok: number; aktif: boolean };
  openingBalance?: number;
  totalMasuk?: number;
  totalKeluar?: number;
  penyesuaianOpname?: number;
  sisa?: number;
  status?: string;
  fifo?: LedgerFifoSummary;
  rows?: LedgerRow[];
  period?: { from: string; to: string };
};
