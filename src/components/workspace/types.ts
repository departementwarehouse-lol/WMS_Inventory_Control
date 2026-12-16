export type WarehouseEntity = 'EPIC' | 'GEA';

export type WorkspaceUser = {
  id: number;
  username: string;
  namaLengkap: string;
  role: string;
  warehouseScope?: string;
};

export type WorkspaceTabKey = 'stok' | 'inbound' | 'outbound' | 'opname' | 'procurement';

export type StockItem = {
  kodeBarang: string;
  namaBarang: string;
  satuan: string;
  saldo: number;
  minStok: number;
  status: 'AMAN' | 'MENIPIS' | 'HABIS';
  aktif: boolean;
};

export type WorkspaceSummary = {
  totalSkuAktif: number;
  jumlahMenipis: number;
  jumlahHabis: number;
  totalDoBulanBerjalan: number;
  totalInboundBulanBerjalan: number;
};

export type InboundItem = {
  id: number;
  tanggal: string;
  noDokumen: string;
  supplier: string | null;
  kodeBarang: string;
  namaBarang: string | null;
  qtyLolosQc: number;
  qtyReject: number;
  statusQc: string;
  pic: string | null;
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
};

export type OpnameItem = {
  id: number;
  periode: string;
  tanggalSo: string;
  kodeBarang: string;
  namaBarang: string | null;
  stokSistem: number;
  stokFisik: number;
  selisih: number;
  statusRekonsiliasi: string;
  alasanSelisih: string | null;
  pic: string | null;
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
  status: string;
};

export type ToastTone = 'success' | 'error' | 'info' | 'warning';
