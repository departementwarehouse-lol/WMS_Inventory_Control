import dotenv from 'dotenv';
import { defineConfig } from 'drizzle-kit';

dotenv.config({ path: '.env.local' });

const databaseUrl = process.env.DATABASE_URL_EPIC;
if (!databaseUrl) {
  throw new Error(
    '[drizzle.epic.config] Missing DATABASE_URL_EPIC. Set it in .env.local before running db:push:epic.'
  );
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/warehouse.ts',
  out: './drizzle/epic',
  dbCredentials: {
    url: databaseUrl,
  },
  strict: true,
  verbose: true,
});
