import { and, asc, eq, ilike, inArray, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbMaster } from '@/db';
import { leadTimeOutlet, masterOutlet } from '@/db/schema/master';
import { canManageUsers } from '@/lib/user-admin';
import { getSessionFromCookies } from '@/lib/server-auth';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

type NormalizedLeadItem = {
  kodeOutlet: string;
  namaOutlet?: string;
  kotaKab?: string;
  leadTimeHari: number;
  ekspedisiDefault?: string;
};

export async function GET(request: Request) {
  const session = await getSessionFromCookies();
  if (!session) return jsonError('Belum login.', 401);

  try {
    const url = new URL(request.url);
    const q = (url.searchParams.get('q') || '').trim();
    const conditions = [] as any[];
    conditions.push(eq(masterOutlet.aktif, true));
    if (q) {
      const like = `%${q}%`;
      const qCondition = or(ilike(masterOutlet.kodeOutlet, like), ilike(masterOutlet.namaOutlet, like), ilike(masterOutlet.kotaKab, like));
      if (qCondition) conditions.push(qCondition);
    }

    const rows = await dbMaster
      .select({
        kodeOutlet: masterOutlet.kodeOutlet,
        namaOutlet: masterOutlet.namaOutlet,
        kotaKab: masterOutlet.kotaKab,
        leadTimeHari: leadTimeOutlet.leadTimeHari,
        ekspedisiDefault: leadTimeOutlet.ekspedisiDefault,
      })
      .from(masterOutlet)
      .leftJoin(leadTimeOutlet, eq(leadTimeOutlet.kodeOutlet, masterOutlet.kodeOutlet))
      .where(and(...conditions))
      .orderBy(asc(masterOutlet.namaOutlet), asc(masterOutlet.kodeOutlet));

    return NextResponse.json({
      ok: true,
      rows: rows.map((r) => ({
        kodeOutlet: r.kodeOutlet,
        namaOutlet: r.namaOutlet,
        kotaKab: r.kotaKab ?? null,
        leadTimeHari: r.leadTimeHari === null || r.leadTimeHari === undefined ? null : Number(r.leadTimeHari),
        ekspedisiDefault: r.ekspedisiDefault ?? null,
      })),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal memuat lead time outlet.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}

async function saveLeadTimes(request: Request) {
  const session = await getSessionFromCookies();
  if (!session) return jsonError('Belum login.', 401);
  if (!canManageUsers(session.role)) return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat mengatur lead time outlet.', 403);

  try {
    const body = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const rawItems: unknown[] = Array.isArray(body.items) ? body.items : [body];
    if (rawItems.length === 0) return jsonError('Minimal 1 outlet.');
    if (rawItems.length > 500) return jsonError('Maksimal 500 outlet per simpan.');

    const normalized: NormalizedLeadItem[] = [];
    for (let i = 0; i < rawItems.length; i++) {
      const it = (rawItems[i] ?? {}) as Record<string, unknown>;
      const kodeOutlet = String(it.kodeOutlet ?? '').trim();
      if (!kodeOutlet) return jsonError(`Item #${i + 1}: kodeOutlet wajib diisi.`);
      const leadRaw = Number(it.leadTimeHari);
      if (!Number.isFinite(leadRaw) || !Number.isInteger(leadRaw) || leadRaw < 0 || leadRaw > 90) {
        return jsonError(`Item #${i + 1}: leadTimeHari harus bilangan bulat 0-90.`);
      }
      normalized.push({
        kodeOutlet,
        namaOutlet: String(it.namaOutlet ?? '').trim() || undefined,
        kotaKab: String(it.kotaKab ?? '').trim() || undefined,
        leadTimeHari: leadRaw,
        ekspedisiDefault: String(it.ekspedisiDefault ?? '').trim() || undefined,
      });
    }

    const codes = Array.from(new Set(normalized.map((n) => n.kodeOutlet)));
    const outlets = await dbMaster
      .select({ kodeOutlet: masterOutlet.kodeOutlet, namaOutlet: masterOutlet.namaOutlet, kotaKab: masterOutlet.kotaKab })
      .from(masterOutlet)
      .where(inArray(masterOutlet.kodeOutlet, codes));
    const outletMap = new Map(outlets.map((o) => [o.kodeOutlet, o]));
    for (const code of codes) {
      if (!outletMap.has(code)) return jsonError(`Kode outlet ${code} tidak ditemukan di master_outlet.`, 404);
    }

    // Upsert berurutan (neon-http: tanpa transaksi).
    let saved = 0;
    for (const item of normalized) {
      const outlet = outletMap.get(item.kodeOutlet);
      const namaOutlet = item.namaOutlet || outlet?.namaOutlet || null;
      const kotaKab = item.kotaKab || outlet?.kotaKab || null;
      await dbMaster
        .insert(leadTimeOutlet)
        .values({
          kodeOutlet: item.kodeOutlet,
          namaOutlet,
          kotaKab,
          leadTimeHari: item.leadTimeHari,
          ekspedisiDefault: item.ekspedisiDefault || null,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: leadTimeOutlet.kodeOutlet,
          set: {
            namaOutlet,
            kotaKab,
            leadTimeHari: item.leadTimeHari,
            ekspedisiDefault: item.ekspedisiDefault || null,
            updatedAt: new Date(),
          },
        });
      saved += 1;
    }

    return NextResponse.json({ ok: true, saved });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal menyimpan lead time outlet.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  return saveLeadTimes(request);
}

export async function PUT(request: Request) {
  return saveLeadTimes(request);
}
