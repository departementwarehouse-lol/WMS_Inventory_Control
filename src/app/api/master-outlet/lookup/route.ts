import { asc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbMaster } from '@/db';
import { leadTimeOutlet, masterOutlet } from '@/db/schema/master';
import { getSessionFromCookies } from '@/lib/server-auth';

export async function GET() {
  const session = await getSessionFromCookies();
  if (!session) {
    return NextResponse.json({ ok: false, error: 'Belum login.' }, { status: 401 });
  }

  try {
    const [outlets, leadTimes] = await Promise.all([
      dbMaster
        .select({
          kodeOutlet: masterOutlet.kodeOutlet,
          namaOutlet: masterOutlet.namaOutlet,
          kotaKab: masterOutlet.kotaKab,
        })
        .from(masterOutlet)
        .where(eq(masterOutlet.aktif, true))
        .orderBy(asc(masterOutlet.namaOutlet), asc(masterOutlet.kodeOutlet)),
      dbMaster
        .select({
          kodeOutlet: leadTimeOutlet.kodeOutlet,
          leadTimeHari: leadTimeOutlet.leadTimeHari,
        })
        .from(leadTimeOutlet),
    ]);

    const leadByKode = new Map<string, number>();
    for (const lt of leadTimes) {
      const key = String(lt.kodeOutlet || '').trim();
      if (!key) continue;
      leadByKode.set(key, Number(lt.leadTimeHari ?? 0));
    }

    const rows = outlets.map((o) => ({
      kodeOutlet: o.kodeOutlet,
      namaOutlet: o.namaOutlet,
      kotaKab: o.kotaKab ?? null,
      leadTimeHari: leadByKode.has(o.kodeOutlet) ? (leadByKode.get(o.kodeOutlet) ?? null) : null,
    }));

    return NextResponse.json({ ok: true, rows });
  } catch (error) {
    console.error('[master-outlet/lookup] failed:', error);
    return NextResponse.json(
      { ok: false, error: 'Gagal memuat master outlet.' },
      { status: 500 }
    );
  }
}
