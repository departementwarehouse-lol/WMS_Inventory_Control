import dotenv from 'dotenv';
import { defineConfig } from 'drizzle-kit';

dotenv.config({ path: '.env.local' });

const databaseUrl = process.env.DATABASE_URL_MASTER;
if (!databaseUrl) {
  throw new Error(
    '[drizzle.master.config] Missing DATABASE_URL_MASTER. Set it in .env.local before running db:push:master.'
  );
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/db/schema/master.ts',
  out: './drizzle/master',
  dbCredentials: {
    url: databaseUrl,
  },
  strict: true,
  verbose: true,
});
