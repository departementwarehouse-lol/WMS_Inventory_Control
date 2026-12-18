import { sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbEpic, dbGea, dbMaster } from '@/db';

type DatabaseKey = 'master' | 'epic' | 'gea';

type DatabaseStatus =
  | { status: 'connected' }
  | { status: 'error'; message: string };

type QueryableDb = {
  execute: (query: ReturnType<typeof sql>) => Promise<unknown>;
};

async function checkDatabase(
  name: DatabaseKey,
  db: QueryableDb
): Promise<[DatabaseKey, DatabaseStatus]> {
  try {
    await db.execute(sql`SELECT 1`);
    return [name, { status: 'connected' }];
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return [name, { status: 'error', message }];
  }
}

export async function GET() {
  const checks = await Promise.all([
    checkDatabase('master', dbMaster),
    checkDatabase('epic', dbEpic),
    checkDatabase('gea', dbGea),
  ]);

  const databases = Object.fromEntries(checks) as Record<DatabaseKey, DatabaseStatus>;
  const allConnected = checks.every(([, result]) => result.status === 'connected');

  return NextResponse.json(
    {
      ok: allConnected,
      databases: {
        master: databases.master.status,
        epic: databases.epic.status,
        gea: databases.gea.status,
      },
      ...(allConnected || process.env.NODE_ENV === 'production'
        ? {}
        : {
            errors: Object.fromEntries(
              checks
                .filter(([, result]) => result.status === 'error')
                .map(([name, result]) => [
                  name,
                  result.status === 'error' ? result.message : '',
                ])
            ),
          }),
    },
    { status: allConnected ? 200 : 503 }
  );
}
