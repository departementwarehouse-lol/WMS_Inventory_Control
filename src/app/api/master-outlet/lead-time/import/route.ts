import { inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbMaster } from '@/db';
import { leadTimeOutlet, masterOutlet } from '@/db/schema/master';
import { getSessionFromCookies } from '@/lib/server-auth';
import { canManageUsers } from '@/lib/user-admin';

function isViewer(role: unknown): boolean {
  return String(role ?? '').trim().toUpperCase() === 'VIEWER';
}

export async function POST(request: Request) {
  const session = await getSessionFromCookies();
  if (!session) return NextResponse.json({ ok: false, error: 'Belum login.' }, { status: 401 });
  if (!canManageUsers(session.role)) return NextResponse.json({ ok: false, error: 'Akses ditolak. Hanya SPV/SUPERVISOR/HOD/SUPER_ADMIN yang dapat import lead time.' }, { status: 403 });

  try {
    const body = await request.json().catch(() => null) as { rows?: Array<Record<string, unknown>> } | null;
    const rows = Array.isArray(body?.rows) ? body!.rows : null;
    if (!rows) return NextResponse.json({ ok: false, error: 'Body JSON tidak valid. Harus berisi { rows: [...] }.' }, { status: 400 });
    if (rows.length === 0) return NextResponse.json({ ok: false, error: 'Tidak ada baris untuk diimport.' }, { status: 400 });
    if (rows.length > 1000) return NextResponse.json({ ok: false, error: 'Maksimal 1000 baris per import.' }, { status: 400 });

    const codes = Array.from(new Set(rows.map((r) => String(r.outlet ?? '').trim()).filter(Boolean)));
    const outletRows = codes.length ? await dbMaster.select({ kodeOutlet: masterOutlet.kodeOutlet, namaOutlet: masterOutlet.namaOutlet, kotaKab: masterOutlet.kotaKab }).from(masterOutlet).where(inArray(masterOutlet.kodeOutlet, codes)) : [];
    const outletMap = new Map(outletRows.map((o) => [o.kodeOutlet, o]));

    let success = 0;
    const errors: Array<{ row: number; outlet?: string; error: string }> = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      const kodeOutlet = String(r.outlet ?? '').trim();
      const leadRaw = Number(r.lead_time_hari);
      if (!kodeOutlet) { errors.push({ row: i + 2, error: 'outlet wajib diisi.' }); continue; }
      if (!outletMap.has(kodeOutlet)) { errors.push({ row: i + 2, outlet: kodeOutlet, error: `Outlet ${kodeOutlet} tidak ditemukan.` }); continue; }
      if (!Number.isFinite(leadRaw) || !Number.isInteger(leadRaw) || leadRaw < 0) { errors.push({ row: i + 2, outlet: kodeOutlet, error: 'lead_time_hari harus bilangan bulat >= 0.' }); continue; }
      const outlet = outletMap.get(kodeOutlet);
      try {
        await dbMaster.insert(leadTimeOutlet).values({
          kodeOutlet,
          namaOutlet: outlet?.namaOutlet ?? null,
          kotaKab: outlet?.kotaKab ?? null,
          leadTimeHari: leadRaw,
          updatedAt: new Date(),
        }).onConflictDoUpdate({
          target: leadTimeOutlet.kodeOutlet,
          set: { leadTimeHari: leadRaw, namaOutlet: outlet?.namaOutlet ?? null, kotaKab: outlet?.kotaKab ?? null, updatedAt: new Date() },
        });
        success += 1;
      } catch (insertError) {
        errors.push({ row: i + 2, outlet: kodeOutlet, error: insertError instanceof Error ? insertError.message : 'Gagal menyimpan baris.' });
      }
    }

    return NextResponse.json({ ok: true, summary: { success, failed: errors.length }, errors });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal import lead time.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
