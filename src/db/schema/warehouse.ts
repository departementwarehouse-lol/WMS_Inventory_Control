import {
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core';

export const masterBarang = pgTable('master_barang', {
  id: serial('id').primaryKey(),
  kodeBarang: varchar('kode_barang', { length: 100 }).notNull().unique(),
  namaBarang: varchar('nama_barang', { length: 255 }).notNull(),
  kategori: varchar('kategori', { length: 100 }),
  satuan: varchar('satuan', { length: 50 }).notNull().default('PCS'),
  stokAwal: numeric('stok_awal', { precision: 18, scale: 3 }).notNull().default('0'),
  minStok: numeric('min_stok', { precision: 18, scale: 3 }).notNull().default('0'),
  hppSatuan: numeric('hpp_satuan', { precision: 18, scale: 2 }).notNull().default('0'),
  aktif: boolean('aktif').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const bom = pgTable('bom', {
  id: serial('id').primaryKey(),
  kodePaket: varchar('kode_paket', { length: 100 }).notNull().unique(),
  namaPaket: varchar('nama_paket', { length: 255 }).notNull(),
  kategori: varchar('kategori', { length: 100 }),
  aktif: boolean('aktif').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const bomItems = pgTable('bom_items', {
  id: serial('id').primaryKey(),
  kodePaket: varchar('kode_paket', { length: 100 }).notNull(),
  kodeKomponen: varchar('kode_komponen', { length: 100 }).notNull(),
  namaKomponen: varchar('nama_komponen', { length: 255 }),
  qtyPerPaket: numeric('qty_per_paket', { precision: 18, scale: 3 }).notNull(),
  satuan: varchar('satuan', { length: 50 }),
});

export const inboundLog = pgTable('inbound_log', {
  id: serial('id').primaryKey(),
  noDokumen: varchar('no_dokumen', { length: 150 }).notNull(),
  tanggal: varchar('tanggal', { length: 10 }).notNull(), // YYYY-MM-DD
  supplier: varchar('supplier', { length: 255 }),
  kodeBarang: varchar('kode_barang', { length: 100 }).notNull(),
  namaBarang: varchar('nama_barang', { length: 255 }),
  qtyDiterima: numeric('qty_diterima', { precision: 18, scale: 3 }).notNull(),
  qtyLolosQc: numeric('qty_lolos_qc', { precision: 18, scale: 3 }).notNull(),
  qtyReject: numeric('qty_reject', { precision: 18, scale: 3 }).notNull().default('0'),
  statusQc: varchar('status_qc', { length: 50 }).notNull().default('PASSED'),
  pic: varchar('pic', { length: 255 }),
  catatan: text('catatan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const outboundLog = pgTable(
  'outbound_log',
  {
    id: serial('id').primaryKey(),
    noDo: varchar('no_do', { length: 150 }).notNull(),
    tanggalOrder: varchar('tanggal_order', { length: 10 }).notNull(), // YYYY-MM-DD
    tanggalPick: varchar('tanggal_pick', { length: 10 }),
    tanggalDispatch: varchar('tanggal_dispatch', { length: 10 }),
    tglAktualTiba: varchar('tgl_aktual_tiba', { length: 10 }),
    kodeOutlet: varchar('kode_outlet', { length: 100 }).notNull(),
    namaOutlet: varchar('nama_outlet', { length: 255 }),
    kodeBarang: varchar('kode_barang', { length: 100 }).notNull(),
    namaBarang: varchar('nama_barang', { length: 255 }),
    qty: numeric('qty', { precision: 18, scale: 3 }).notNull(),
    status: varchar('status', { length: 30 }).notNull(), // DRAFT | PICKED | DISPATCHED | DELIVERED | CANCELLED
    ekspedisi: varchar('ekspedisi', { length: 150 }),
    noResi: varchar('no_resi', { length: 150 }),
    leadTimeHari: integer('lead_time_hari'),
    selisihHari: integer('selisih_hari'),
    pic: varchar('pic', { length: 255 }),
    catatan: text('catatan'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    noDoIdx: index('outbound_log_no_do_idx').on(table.noDo),
    tanggalOrderIdx: index('outbound_log_tanggal_order_idx').on(table.tanggalOrder),
    kodeOutletIdx: index('outbound_log_kode_outlet_idx').on(table.kodeOutlet),
    kodeBarangIdx: index('outbound_log_kode_barang_idx').on(table.kodeBarang),
    statusIdx: index('outbound_log_status_idx').on(table.status),
  })
);

export const stockOpname = pgTable('stock_opname', {
  id: serial('id').primaryKey(),
  periode: varchar('periode', { length: 7 }).notNull(), // YYYY-MM
  tanggalSo: varchar('tanggal_so', { length: 10 }).notNull(),
  kodeBarang: varchar('kode_barang', { length: 100 }).notNull(),
  namaBarang: varchar('nama_barang', { length: 255 }),
  stokSistem: numeric('stok_sistem', { precision: 18, scale: 3 }).notNull(),
  stokFisik: numeric('stok_fisik', { precision: 18, scale: 3 }).notNull(),
  selisih: numeric('selisih', { precision: 18, scale: 3 }).notNull(),
  statusRekonsiliasi: varchar('status_rekonsiliasi', { length: 50 }).notNull().default('OPEN'),
  alasanSelisih: text('alasan_selisih'),
  pic: varchar('pic', { length: 255 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const pengajuanOrder = pgTable('pengajuan_order', {
  id: serial('id').primaryKey(),
  noPoSupplier: varchar('no_po_supplier', { length: 150 }).notNull().unique(),
  tanggalPengajuan: varchar('tanggal_pengajuan', { length: 10 }).notNull(),
  supplier: varchar('supplier', { length: 255 }),
  kodeBarang: varchar('kode_barang', { length: 100 }).notNull(),
  namaBarang: varchar('nama_barang', { length: 255 }),
  qtyOrder: numeric('qty_order', { precision: 18, scale: 3 }).notNull(),
  qtyTerealisasi: numeric('qty_teralisasi', { precision: 18, scale: 3 }).notNull().default('0'),
  estimasiTiba: varchar('estimasi_tiba', { length: 10 }),
  status: varchar('status', { length: 50 }).notNull().default('ON_PROGRESS'),
  catatan: text('catatan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type MasterBarang = typeof masterBarang.$inferSelect;
export type NewMasterBarang = typeof masterBarang.$inferInsert;
export type Bom = typeof bom.$inferSelect;
export type NewBom = typeof bom.$inferInsert;
export type BomItem = typeof bomItems.$inferSelect;
export type NewBomItem = typeof bomItems.$inferInsert;
export type InboundLog = typeof inboundLog.$inferSelect;
export type NewInboundLog = typeof inboundLog.$inferInsert;
export type OutboundLog = typeof outboundLog.$inferSelect;
export type NewOutboundLog = typeof outboundLog.$inferInsert;
export type StockOpname = typeof stockOpname.$inferSelect;
export type NewStockOpname = typeof stockOpname.$inferInsert;
export type PengajuanOrder = typeof pengajuanOrder.$inferSelect;
export type NewPengajuanOrder = typeof pengajuanOrder.$inferInsert;
