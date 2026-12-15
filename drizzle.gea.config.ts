import dotenv from 'dotenv';
import { defineConfig } from 'drizzle-kit';

dotenv.config({ path: '.env.local' });

const databaseUrl = process.env.DATABASE_URL_GEA;
if (!databaseUrl) {
  throw new Error(
    '[drizzle.gea.config] Missing DATABASE_URL_GEA. Set it in .env.local before running db:push:gea.'
  );
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/warehouse.ts',
  out: './drizzle/gea',
  dbCredentials: {
    url: databaseUrl,
  },
  strict: true,
  verbose: true,
});
