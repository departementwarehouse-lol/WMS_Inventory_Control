// Seed CoA standar FAT ke DB_EPIC & DB_GEA (idempoten, tanpa transaksi).
// Jalankan: node --import tsx scripts/seed-fat-coa.mjs
import fs from 'node:fs';
import { neon } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-http';
import * as schema from '../src/db/schema/warehouse.ts';
import { seedFatCoa } from '../src/lib/fat-coa.ts';

const env = fs.readFileSync('.env.local', 'utf8');
for (const line of env.split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}

for (const key of ['DATABASE_URL_EPIC', 'DATABASE_URL_GEA']) {
  if (!process.env[key]) {
    console.log(key, 'MISSING');
    continue;
  }
  const db = drizzle(neon(process.env[key]), { schema });
  const result = await seedFatCoa(db);
  console.log(`${key}: inserted=${result.inserted} total_standard=${result.total}`);
}
console.log('DONE');
