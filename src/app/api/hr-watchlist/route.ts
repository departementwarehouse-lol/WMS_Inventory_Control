import { asc, desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbMaster } from '@/db';
import { hrWatchlist, masterOutlet } from '@/db/schema/master';
import {
  filterHrWatchlistRows,
  normalizeHrWatchlistQuery,
  normalizeHrWatchlistStatusFilter,
  normalizeKodeOutlet,
  validateHrWatchlistCreatePayload,
  validateHrWatchlistPatchPayload,
} from '@/lib/hr-watchlist';
import { getSessionFromCookies } from '@/lib/server-auth';
import { getTodayWitaIso } from '@/lib/warehouse';

function jsonError(message: string, status = 400) {
  return NextResponse.json({ ok: false, error: message }, { status });
}

const MANAGERIAL_ROLES = new Set(['SPV', 'SUPERVISOR', 'HOD', 'SUPER_ADMIN']);

async function requireManagerialSession() {
  const session = await getSessionFromCookies();
  if (!session) {
    return { ok: false as const, response: jsonError('Belum login.', 401) };
  }
  const role = String(session.role || '').trim().toUpperCase();
  if (!MANAGERIAL_ROLES.has(role)) {
    return { ok: false as const, response: jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat mengakses HR Watchlist.', 403) };
  }
  return { ok: true as const, session };
}

function serializeRow(row: {
  id: number;
  kodeOutlet: string;
  namaOutlet: string;
  kotaKab: string | null;
  tanggalMonitoring: string | null;
  statusPemantauan: string;
  catatan: string | null;
  updatedBy: string | null;
  updatedAt: Date;
}) {
  return {
    id: row.id,
    kodeOutlet: row.kodeOutlet,
    namaOutlet: row.namaOutlet,
    kotaKab: row.kotaKab,
    tanggalMonitoring: row.tanggalMonitoring,
    statusPemantauan: row.statusPemantauan,
    catatan: row.catatan,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : String(row.updatedAt),
  };
}

export async function GET(request: Request) {
  const auth = await requireManagerialSession();
  if (!auth.ok) return auth.response;
  try {
    const url = new URL(request.url);
    const statusFilter = normalizeHrWatchlistStatusFilter(url.searchParams.get('status'));
    const q = normalizeHrWatchlistQuery(url.searchParams.get('q'));

    const rows = await dbMaster
      .select({
        id: hrWatchlist.id,
        kodeOutlet: hrWatchlist.kodeOutlet,
        namaOutlet: hrWatchlist.namaOutlet,
        kotaKab: hrWatchlist.kotaKab,
        tanggalMonitoring: hrWatchlist.tanggalMonitoring,
        statusPemantauan: hrWatchlist.statusPemantauan,
        catatan: hrWatchlist.catatan,
        updatedBy: hrWatchlist.updatedBy,
        updatedAt: hrWatchlist.updatedAt,
      })
      .from(hrWatchlist)
      .orderBy(desc(hrWatchlist.tanggalMonitoring), asc(hrWatchlist.namaOutlet), asc(hrWatchlist.kodeOutlet));

    const filtered = filterHrWatchlistRows(rows, { q, status: statusFilter });

    return NextResponse.json({
      ok: true,
      filters: { status: statusFilter, q },
      rows: filtered.map(serializeRow),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const isConfigError = message.includes('DATABASE_URL_MASTER');
    return NextResponse.json(
      {
        ok: false,
        error: isConfigError ? 'Konfigurasi database master belum lengkap.' : 'Gagal memuat data HR Watchlist.',
        detail: process.env.NODE_ENV === 'production' ? undefined : message,
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const auth = await requireManagerialSession();
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const parsed = validateHrWatchlistCreatePayload(body, { fallbackTodayWita: getTodayWitaIso() });
    if (!parsed.ok) return jsonError(parsed.error);

    const payload = parsed.data;
    let namaOutlet = payload.namaOutlet;
    let kotaKab = payload.kotaKab;

    if (!namaOutlet || !kotaKab) {
      const [outlet] = await dbMaster
        .select({
          kodeOutlet: masterOutlet.kodeOutlet,
          namaOutlet: masterOutlet.namaOutlet,
          kotaKab: masterOutlet.kotaKab,
        })
        .from(masterOutlet)
        .where(eq(masterOutlet.kodeOutlet, payload.kodeOutlet))
        .limit(1);
      if (outlet) {
        namaOutlet = namaOutlet || outlet.namaOutlet || payload.kodeOutlet;
        kotaKab = kotaKab || outlet.kotaKab || null;
      }
    }

    if (!namaOutlet) {
      return jsonError('namaOutlet wajib diisi (atau pilih kodeOutlet yang ada di master_outlet).');
    }

    const updatedBy = auth.session.namaLengkap || auth.session.username;
    const now = new Date();

    const [existing] = await dbMaster
      .select({ id: hrWatchlist.id })
      .from(hrWatchlist)
      .where(eq(hrWatchlist.kodeOutlet, payload.kodeOutlet))
      .limit(1);

    let row;
    if (existing) {
      const updated = await dbMaster
        .update(hrWatchlist)
        .set({
          namaOutlet,
          kotaKab,
          tanggalMonitoring: payload.tanggalMonitoring,
          statusPemantauan: payload.statusPemantauan,
          catatan: payload.catatan,
          updatedBy,
          updatedAt: now,
        })
        .where(eq(hrWatchlist.kodeOutlet, payload.kodeOutlet))
        .returning({
          id: hrWatchlist.id,
          kodeOutlet: hrWatchlist.kodeOutlet,
          namaOutlet: hrWatchlist.namaOutlet,
          kotaKab: hrWatchlist.kotaKab,
          tanggalMonitoring: hrWatchlist.tanggalMonitoring,
          statusPemantauan: hrWatchlist.statusPemantauan,
          catatan: hrWatchlist.catatan,
          updatedBy: hrWatchlist.updatedBy,
          updatedAt: hrWatchlist.updatedAt,
        });
      row = updated[0];
    } else {
      const inserted = await dbMaster
        .insert(hrWatchlist)
        .values({
          kodeOutlet: payload.kodeOutlet,
          namaOutlet,
          kotaKab,
          tanggalMonitoring: payload.tanggalMonitoring,
          statusPemantauan: payload.statusPemantauan,
          catatan: payload.catatan,
          updatedBy,
          updatedAt: now,
        })
        .returning({
          id: hrWatchlist.id,
          kodeOutlet: hrWatchlist.kodeOutlet,
          namaOutlet: hrWatchlist.namaOutlet,
          kotaKab: hrWatchlist.kotaKab,
          tanggalMonitoring: hrWatchlist.tanggalMonitoring,
          statusPemantauan: hrWatchlist.statusPemantauan,
          catatan: hrWatchlist.catatan,
          updatedBy: hrWatchlist.updatedBy,
          updatedAt: hrWatchlist.updatedAt,
        });
      row = inserted[0];
    }

    return NextResponse.json(
      { ok: true, row: row ? serializeRow(row) : null },
      { status: existing ? 200 : 201 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const isConfigError = message.includes('SESSION_SECRET') || message.includes('DATABASE_URL_MASTER');
    return NextResponse.json(
      {
        ok: false,
        error: isConfigError ? 'Konfigurasi server/database belum lengkap.' : 'Gagal menyimpan data HR Watchlist.',
        detail: process.env.NODE_ENV === 'production' ? undefined : message,
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const auth = await requireManagerialSession();
    if (!auth.ok) return auth.response;

    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body) return jsonError('Body JSON tidak valid.');

    const parsed = validateHrWatchlistPatchPayload(body, { fallbackTodayWita: getTodayWitaIso() });
    if (!parsed.ok) return jsonError(parsed.error);

    const [existing] = await dbMaster
      .select({ id: hrWatchlist.id })
      .from(hrWatchlist)
      .where(eq(hrWatchlist.kodeOutlet, parsed.data.kodeOutlet))
      .limit(1);
    if (!existing) return jsonError('Data HR Watchlist tidak ditemukan.', 404);

    const updates: Partial<typeof hrWatchlist.$inferInsert> = {
      updatedBy: auth.session.namaLengkap || auth.session.username,
      updatedAt: new Date(),
    };
    if (parsed.data.statusPemantauan !== undefined) updates.statusPemantauan = parsed.data.statusPemantauan;
    if (parsed.data.tanggalMonitoring !== undefined) updates.tanggalMonitoring = parsed.data.tanggalMonitoring;
    if (parsed.data.catatan !== undefined) updates.catatan = parsed.data.catatan;

    const updated = await dbMaster
      .update(hrWatchlist)
      .set(updates)
      .where(eq(hrWatchlist.kodeOutlet, parsed.data.kodeOutlet))
      .returning({
        id: hrWatchlist.id,
        kodeOutlet: hrWatchlist.kodeOutlet,
        namaOutlet: hrWatchlist.namaOutlet,
        kotaKab: hrWatchlist.kotaKab,
        tanggalMonitoring: hrWatchlist.tanggalMonitoring,
        statusPemantauan: hrWatchlist.statusPemantauan,
        catatan: hrWatchlist.catatan,
        updatedBy: hrWatchlist.updatedBy,
        updatedAt: hrWatchlist.updatedAt,
      });

    return NextResponse.json({ ok: true, row: updated[0] ? serializeRow(updated[0]) : null });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const isConfigError = message.includes('SESSION_SECRET') || message.includes('DATABASE_URL_MASTER');
    return NextResponse.json(
      {
        ok: false,
        error: isConfigError ? 'Konfigurasi server/database belum lengkap.' : 'Gagal memperbarui data HR Watchlist.',
        detail: process.env.NODE_ENV === 'production' ? undefined : message,
      },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const auth = await requireManagerialSession();
    if (!auth.ok) return auth.response;

    const url = new URL(request.url);
    let kodeOutlet = normalizeKodeOutlet(url.searchParams.get('kodeOutlet'));
    if (!kodeOutlet) {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      if (body) kodeOutlet = normalizeKodeOutlet(body.kodeOutlet);
    }
    if (!kodeOutlet) return jsonError('kodeOutlet wajib diisi.');

    const deleted = await dbMaster
      .delete(hrWatchlist)
      .where(eq(hrWatchlist.kodeOutlet, kodeOutlet))
      .returning({ id: hrWatchlist.id, kodeOutlet: hrWatchlist.kodeOutlet });

    if (deleted.length === 0) return jsonError('Data HR Watchlist tidak ditemukan.', 404);

    return NextResponse.json({ ok: true, deleted: deleted[0] });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const isConfigError = message.includes('SESSION_SECRET') || message.includes('DATABASE_URL_MASTER');
    return NextResponse.json(
      {
        ok: false,
        error: isConfigError ? 'Konfigurasi server/database belum lengkap.' : 'Gagal menghapus data HR Watchlist.',
        detail: process.env.NODE_ENV === 'production' ? undefined : message,
      },
      { status: 500 }
    );
  }
}
