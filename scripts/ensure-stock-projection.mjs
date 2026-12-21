// Memastikan tabel stock_projection tersedia di DB_EPIC & DB_GEA (idempoten, tanpa transaksi).
// Jalankan: node --import tsx scripts/ensure-stock-projection.mjs
import fs from 'node:fs';
import { neon } from '@neondatabase/serverless';

const env = fs.readFileSync('.env.local', 'utf8');
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}

for (const key of ['DATABASE_URL_EPIC', 'DATABASE_URL_GEA']) {
  if (!process.env[key]) {
    console.log(key, 'MISSING');
    process.exitCode = 1;
    continue;
  }
  const sql = neon(process.env[key]);
  await sql`
    CREATE TABLE IF NOT EXISTS stock_projection (
      id serial PRIMARY KEY,
      periode varchar(7) NOT NULL,
      kode_barang varchar(100) NOT NULL,
      qty_proyeksi numeric(18,3) NOT NULL DEFAULT 0,
      catatan text,
      updated_by varchar(255),
      updated_at timestamp with time zone NOT NULL DEFAULT now()
    )
  `;
  await sql`CREATE INDEX IF NOT EXISTS stock_projection_periode_idx ON stock_projection (periode)`;
  await sql`CREATE INDEX IF NOT EXISTS stock_projection_kode_barang_idx ON stock_projection (kode_barang)`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS stock_projection_periode_kode_unique ON stock_projection (periode, kode_barang)`;
  const rows = await sql`
    SELECT count(*)::int AS cols
    FROM information_schema.columns
    WHERE table_name = 'stock_projection'
  `;
  console.log(`${key}: stock_projection ready (${rows[0]?.cols ?? 0} columns)`);
}
console.log('DONE');
