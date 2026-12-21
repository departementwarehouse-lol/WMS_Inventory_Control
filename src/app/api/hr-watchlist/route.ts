import { asc, desc, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbMaster, getWarehouseDb } from '@/db';
import { hrWatchlist, masterOutlet } from '@/db/schema/master';
import { outboundLog } from '@/db/schema/warehouse';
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
const HR_OFFICIAL_SKUS = new Set(['100053','100052','100051','100025','100026','100027','100028','100029','100030','100031','100032','100018','100019','100023','100024','100004','100005','100006','100007','100009','100010','100011','100012','100013','100014','100015','100016','100017']);
const HR_COMPLETED_STATUSES = new Set(['DISPATCHED', 'DELIVERED', 'TERKIRIM', 'COMPLETED']);

function normalizeName(v: unknown): string {
  return String(v ?? '').trim().toUpperCase().replace(/\s+/g, ' ');
}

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

async function evaluateHrRows(rows: Array<{ kodeOutlet: string; namaOutlet: string }>, from: 'EPIC' | 'GEA' | 'ALL') {
  const entities: Array<'EPIC' | 'GEA'> = from === 'ALL' ? ['EPIC', 'GEA'] : [from];
  const byOutlet = new Map<string, { dispatchedSkuCount: number; matchedSkuCodes: Set<string>; totalDispatchRows: number }>();

  for (const entity of entities) {
    const db = getWarehouseDb(entity);
    const outRows = await db
      .select({
        kodeOutlet: outboundLog.kodeOutlet,
        namaOutlet: outboundLog.namaOutlet,
        kodeBarang: outboundLog.kodeBarang,
        status: outboundLog.status,
      })
      .from(outboundLog);

    for (const r of outRows) {
      const status = String(r.status || '').trim().toUpperCase();
      const sku = String(r.kodeBarang || '').trim();
      if (!HR_COMPLETED_STATUSES.has(status) || !HR_OFFICIAL_SKUS.has(sku)) continue;
      const keys = [normalizeName(r.kodeOutlet), normalizeName(r.namaOutlet)].filter(Boolean);
      for (const key of keys) {
        const cur = byOutlet.get(key) ?? { dispatchedSkuCount: 0, matchedSkuCodes: new Set<string>(), totalDispatchRows: 0 };
        cur.totalDispatchRows += 1;
        cur.matchedSkuCodes.add(sku);
        cur.dispatchedSkuCount = cur.matchedSkuCodes.size;
        byOutlet.set(key, cur);
      }
    }
  }

  return rows.map((row) => {
    const keys = [normalizeName(row.kodeOutlet), normalizeName(row.namaOutlet)].filter(Boolean);
    let found: { dispatchedSkuCount: number; matchedSkuCodes: Set<string>; totalDispatchRows: number } | undefined;
    for (const k of keys) {
      const v = byOutlet.get(k);
      if (v && (!found || v.dispatchedSkuCount > found.dispatchedSkuCount)) found = v;
    }
    const dispatchedSkuCount = found?.dispatchedSkuCount ?? 0;
    return {
      isCompleted: dispatchedSkuCount > 0,
      dispatchedSkuCount,
      matchedSkuCodes: Array.from(found?.matchedSkuCodes ?? []).sort(),
      totalDispatchRows: found?.totalDispatchRows ?? 0,
    };
  });
}

export async function GET(request: Request) {
  const auth = await requireManagerialSession();
  if (!auth.ok) return auth.response;
  try {
    const url = new URL(request.url);
    const statusFilter = normalizeHrWatchlistStatusFilter(url.searchParams.get('status'));
    const q = normalizeHrWatchlistQuery(url.searchParams.get('q'));
    const fromRaw = String(url.searchParams.get('from') || 'ALL').trim().toUpperCase();
    const from: 'EPIC' | 'GEA' | 'ALL' = fromRaw === 'EPIC' || fromRaw === 'GEA' ? fromRaw : 'ALL';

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
    const evaluations = await evaluateHrRows(filtered.map((r) => ({ kodeOutlet: r.kodeOutlet, namaOutlet: r.namaOutlet })), from);
    const enriched = filtered.map((r, idx) => ({ ...serializeRow(r), evaluation: evaluations[idx] }));

    const summary = {
      total: enriched.length,
      aktif: enriched.filter((r) => String(r.statusPemantauan).toUpperCase() !== 'SELESAI').length,
      selesai: enriched.filter((r) => String(r.statusPemantauan).toUpperCase() === 'SELESAI').length,
      completed100: enriched.filter((r) => r.evaluation?.isCompleted).length,
      incomplete: enriched.filter((r) => !r.evaluation?.isCompleted).length,
    };

    return NextResponse.json({
      ok: true,
      from,
      filters: { status: statusFilter, q, from },
      summary,
      rows: enriched,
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
