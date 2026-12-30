import {
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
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
  pengajuanId: integer('pengajuan_id'),
  pengajuanItemId: integer('pengajuan_item_id'),
  hargaSatuan: numeric('harga_satuan', { precision: 18, scale: 2 }).notNull().default('0'),
  qtyTarget: numeric('qty_target', { precision: 18, scale: 3 }),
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
    buktiResiUrl: text('bukti_resi_url'),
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
  picDiscrep: varchar('pic_discrep', { length: 255 }),
  tanggalDiscrep: timestamp('tanggal_discrep', { withTimezone: true }),
  picApprove: varchar('pic_approve', { length: 255 }),
  tanggalApprove: timestamp('tanggal_approve', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const stockProjection = pgTable(
  'stock_projection',
  {
    id: serial('id').primaryKey(),
    periode: varchar('periode', { length: 7 }).notNull(), // YYYY-MM
    kodeBarang: varchar('kode_barang', { length: 100 }).notNull(),
    qtyProyeksi: numeric('qty_proyeksi', { precision: 18, scale: 3 }).notNull().default('0'),
    catatan: text('catatan'),
    updatedBy: varchar('updated_by', { length: 255 }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => ({
    periodeIdx: index('stock_projection_periode_idx').on(table.periode),
    kodeBarangIdx: index('stock_projection_kode_barang_idx').on(table.kodeBarang),
    periodeKodeUnique: uniqueIndex('stock_projection_periode_kode_unique').on(table.periode, table.kodeBarang),
  })
);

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
  perihal: varchar('perihal', { length: 255 }),
  hargaSatuan: numeric('harga_satuan', { precision: 18, scale: 2 }).notNull().default('0'),
  totalNilai: numeric('total_nilai', { precision: 18, scale: 2 }).notNull().default('0'),
  status: varchar('status', { length: 50 }).notNull().default('PENDING_APPROVAL'),
  approvedBy: varchar('approved_by', { length: 150 }),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  alasanTolak: text('alasan_tolak'),
  jenisDokumen: varchar('jenis_dokumen', { length: 30 }).notNull().default('TANPA_KESEPAKATAN'),
  pihakKeduaNama: varchar('pihak_kedua_nama', { length: 200 }),
  pihakKeduaJabatan: varchar('pihak_kedua_jabatan', { length: 200 }),
  dpNominal: numeric('dp_nominal', { precision: 18, scale: 2 }).notNull().default('0'),
  lamaPengerjaanHari: integer('lama_pengerjaan_hari'),
  dendaPerUnit: numeric('denda_per_unit', { precision: 18, scale: 2 }).notNull().default('0'),
  catatanKesepakatan: text('catatan_kesepakatan'),
  linkDrivePdf: text('link_drive_pdf'),
  catatan: text('catatan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const pengajuanOrderItems = pgTable('pengajuan_order_items', {
  id: serial('id').primaryKey(),
  pengajuanId: integer('pengajuan_id').notNull().references(() => pengajuanOrder.id, { onDelete: 'cascade' }),
  kodeBarang: varchar('kode_barang', { length: 100 }).notNull(),
  namaBarang: varchar('nama_barang', { length: 255 }),
  qtyOrder: numeric('qty_order', { precision: 18, scale: 3 }).notNull(),
  qtyTerealisasi: numeric('qty_teralisasi', { precision: 18, scale: 3 }).notNull().default('0'),
  hargaSatuan: numeric('harga_satuan', { precision: 18, scale: 2 }).notNull().default('0'),
  totalNilai: numeric('total_nilai', { precision: 18, scale: 2 }).notNull().default('0'),
});

export const suppliers = pgTable('suppliers', {
  id: serial('id').primaryKey(),
  kodeSupplier: varchar('kode_supplier', { length: 50 }).notNull().unique(),
  namaSupplier: varchar('nama_supplier', { length: 255 }).notNull(),
  picVendor: varchar('pic_vendor', { length: 255 }),
  jabatanAtauUsaha: varchar('jabatan_atau_usaha', { length: 255 }),
  noTelp: varchar('no_telp', { length: 50 }),
  alamat: text('alamat'),
  catatan: text('catatan'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const fatAccounts = pgTable('fat_accounts', {
  id: serial('id').primaryKey(),
  code: varchar('code', { length: 50 }).notNull().unique(),
  name: varchar('name', { length: 255 }).notNull(),
  category: varchar('category', { length: 30 }).notNull(), // ASSET | LIABILITY | EQUITY | REVENUE | COGS | EXPENSE
  parentCode: varchar('parent_code', { length: 50 }),
  normalBalance: varchar('normal_balance', { length: 10 }).notNull(), // DEBIT | CREDIT
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const fatJournalEntries = pgTable('fat_journal_entries', {
  id: serial('id').primaryKey(),
  journalNo: varchar('journal_no', { length: 50 }).notNull().unique(),
  date: varchar('date', { length: 10 }).notNull(), // YYYY-MM-DD
  period: varchar('period', { length: 7 }).notNull(), // YYYY-MM
  description: text('description'),
  sourceType: varchar('source_type', { length: 50 }),
  sourceId: varchar('source_id', { length: 100 }),
  status: varchar('status', { length: 20 }).notNull().default('DRAFT'), // DRAFT | POSTED | VOID
  createdBy: varchar('created_by', { length: 150 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const fatJournalLines = pgTable('fat_journal_lines', {
  id: serial('id').primaryKey(),
  journalId: integer('journal_id').notNull().references(() => fatJournalEntries.id, { onDelete: 'cascade' }),
  accountId: integer('account_id').notNull().references(() => fatAccounts.id),
  debit: numeric('debit', { precision: 18, scale: 2 }).notNull().default('0'),
  credit: numeric('credit', { precision: 18, scale: 2 }).notNull().default('0'),
  memo: varchar('memo', { length: 255 }),
});

export const fatPayments = pgTable('fat_payments', {
  id: serial('id').primaryKey(),
  invoiceId: integer('invoice_id').notNull().references(() => fatInvoices.id, { onDelete: 'cascade' }),
  paymentNo: varchar('payment_no', { length: 60 }).notNull().unique(),
  date: varchar('date', { length: 10 }).notNull(),
  method: varchar('method', { length: 20 }).notNull().default('CASH'), // CASH | TRANSFER | GIRO
  cashAccountId: integer('cash_account_id').references(() => fatAccounts.id),
  amount: numeric('amount', { precision: 18, scale: 2 }).notNull().default('0'),
  notes: text('notes'),
  journalId: integer('journal_id').references(() => fatJournalEntries.id),
  createdBy: varchar('created_by', { length: 150 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const fatInvoices = pgTable('fat_invoices', {
  id: serial('id').primaryKey(),
  type: varchar('type', { length: 10 }).notNull(), // AR | AP
  invoiceNo: varchar('invoice_no', { length: 60 }).notNull().unique(),
  date: varchar('date', { length: 10 }).notNull(),
  dueDate: varchar('due_date', { length: 10 }),
  partnerName: varchar('partner_name', { length: 255 }),
  refDoOrPo: varchar('ref_do_or_po', { length: 150 }),
  subtotal: numeric('subtotal', { precision: 18, scale: 2 }).notNull().default('0'),
  taxRate: numeric('tax_rate', { precision: 6, scale: 2 }).notNull().default('0'),
  taxAmount: numeric('tax_amount', { precision: 18, scale: 2 }).notNull().default('0'),
  totalAmount: numeric('total_amount', { precision: 18, scale: 2 }).notNull().default('0'),
  paidAmount: numeric('paid_amount', { precision: 18, scale: 2 }).notNull().default('0'),
  status: varchar('status', { length: 20 }).notNull().default('UNPAID'), // UNPAID | PARTIAL | PAID | VOID
  journalId: integer('journal_id').references(() => fatJournalEntries.id),
  notes: text('notes'),
  createdBy: varchar('created_by', { length: 150 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const fatInvoiceItems = pgTable('fat_invoice_items', {
  id: serial('id').primaryKey(),
  invoiceId: integer('invoice_id').notNull().references(() => fatInvoices.id, { onDelete: 'cascade' }),
  kodeBarang: varchar('kode_barang', { length: 100 }),
  namaBarang: varchar('nama_barang', { length: 255 }),
  qty: numeric('qty', { precision: 18, scale: 3 }).notNull().default('0'),
  unitPrice: numeric('unit_price', { precision: 18, scale: 2 }).notNull().default('0'),
  subtotal: numeric('subtotal', { precision: 18, scale: 2 }).notNull().default('0'),
});

export const fatTaxRecords = pgTable('fat_tax_records', {
  id: serial('id').primaryKey(),
  invoiceId: integer('invoice_id').notNull().references(() => fatInvoices.id, { onDelete: 'cascade' }),
  taxType: varchar('tax_type', { length: 30 }).notNull(), // PPN_KELUARAN | PPN_MASUKAN | PPH_21 | PPH_23 | PPH_4_2
  nsfp: varchar('nsfp', { length: 50 }),
  taxDate: varchar('tax_date', { length: 10 }),
  dppAmount: numeric('dpp_amount', { precision: 18, scale: 2 }).notNull().default('0'),
  taxRate: numeric('tax_rate', { precision: 6, scale: 2 }).notNull().default('0'),
  taxAmount: numeric('tax_amount', { precision: 18, scale: 2 }).notNull().default('0'),
  status: varchar('status', { length: 20 }).notNull().default('DRAFT'), // DRAFT | REPORTED | VOID
  notes: text('notes'),
  createdBy: varchar('created_by', { length: 150 }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export type MasterBarang = typeof masterBarang.$inferSelect;
export type NewMasterBarang = typeof masterBarang.$inferInsert;
export type InboundLog = typeof inboundLog.$inferSelect;
export type NewInboundLog = typeof inboundLog.$inferInsert;
export type OutboundLog = typeof outboundLog.$inferSelect;
export type NewOutboundLog = typeof outboundLog.$inferInsert;
export type StockOpname = typeof stockOpname.$inferSelect;
export type NewStockOpname = typeof stockOpname.$inferInsert;
export type StockProjection = typeof stockProjection.$inferSelect;
export type NewStockProjection = typeof stockProjection.$inferInsert;
export type PengajuanOrder = typeof pengajuanOrder.$inferSelect;
export type NewPengajuanOrder = typeof pengajuanOrder.$inferInsert;
export type PengajuanOrderItem = typeof pengajuanOrderItems.$inferSelect;
export type NewPengajuanOrderItem = typeof pengajuanOrderItems.$inferInsert;
export type SupplierRow = typeof suppliers.$inferSelect;
export type NewSupplierRow = typeof suppliers.$inferInsert;
export type FatAccount = typeof fatAccounts.$inferSelect;
export type NewFatAccount = typeof fatAccounts.$inferInsert;
export type FatJournalEntry = typeof fatJournalEntries.$inferSelect;
export type NewFatJournalEntry = typeof fatJournalEntries.$inferInsert;
export type FatJournalLine = typeof fatJournalLines.$inferSelect;
export type NewFatJournalLine = typeof fatJournalLines.$inferInsert;
export type FatInvoice = typeof fatInvoices.$inferSelect;
export type NewFatInvoice = typeof fatInvoices.$inferInsert;
export type FatInvoiceItem = typeof fatInvoiceItems.$inferSelect;
export type NewFatInvoiceItem = typeof fatInvoiceItems.$inferInsert;
export type FatPayment = typeof fatPayments.$inferSelect;
export type NewFatPayment = typeof fatPayments.$inferInsert;
export type FatTaxRecord = typeof fatTaxRecords.$inferSelect;
export type NewFatTaxRecord = typeof fatTaxRecords.$inferInsert;
