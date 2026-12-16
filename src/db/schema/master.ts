import {
  boolean,
  integer,
  pgTable,
  serial,
  text,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  username: varchar('username', { length: 100 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  namaLengkap: varchar('nama_lengkap', { length: 255 }).notNull(),
  role: varchar('role', { length: 20 }).notNull(), // 'SPV' | 'STAFF' | 'VIEWER'
  warehouseScope: varchar('warehouse_scope', { length: 16 }).notNull().default('ALL'), // 'EPIC' | 'GEA' | 'ALL'
  aktif: boolean('aktif').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const masterOutlet = pgTable('master_outlet', {
  id: serial('id').primaryKey(),
  kodeOutlet: varchar('kode_outlet', { length: 100 }).notNull().unique(),
  namaOutlet: varchar('nama_outlet', { length: 255 }).notNull(),
  kotaKab: varchar('kota_kab', { length: 150 }),
  provinsi: varchar('provinsi', { length: 150 }),
  kategori: varchar('kategori', { length: 100 }),
  picKontak: varchar('pic_kontak', { length: 255 }),
  alamat: text('alamat'),
  aktif: boolean('aktif').notNull().default(true),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const leadTimeOutlet = pgTable('lead_time_outlet', {
  id: serial('id').primaryKey(),
  kodeOutlet: varchar('kode_outlet', { length: 100 }).notNull().unique(),
  namaOutlet: varchar('nama_outlet', { length: 255 }),
  kotaKab: varchar('kota_kab', { length: 150 }),
  leadTimeHari: integer('lead_time_hari').notNull().default(3),
  ekspedisiDefault: varchar('ekspedisi_default', { length: 150 }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const hrWatchlist = pgTable('hr_watchlist', {
  id: serial('id').primaryKey(),
  kodeOutlet: varchar('kode_outlet', { length: 100 }).notNull().unique(),
  namaOutlet: varchar('nama_outlet', { length: 255 }).notNull(),
  kotaKab: varchar('kota_kab', { length: 150 }),
  tanggalMonitoring: varchar('tanggal_monitoring', { length: 10 }), // YYYY-MM-DD
  statusPemantauan: varchar('status_pemantauan', { length: 50 }).notNull().default('AKTIF'),
  catatan: text('catatan'),
  updatedBy: varchar('updated_by', { length: 255 }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const appConfig = pgTable('app_config', {
  key: varchar('key', { length: 150 }).primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
export type MasterOutlet = typeof masterOutlet.$inferSelect;
export type NewMasterOutlet = typeof masterOutlet.$inferInsert;
export type LeadTimeOutlet = typeof leadTimeOutlet.$inferSelect;
export type NewLeadTimeOutlet = typeof leadTimeOutlet.$inferInsert;
export type HrWatchlist = typeof hrWatchlist.$inferSelect;
export type NewHrWatchlist = typeof hrWatchlist.$inferInsert;
export type AppConfig = typeof appConfig.$inferSelect;
export type NewAppConfig = typeof appConfig.$inferInsert;
