import { NextResponse } from 'next/server';
import { and, desc, eq } from 'drizzle-orm';

import { getWarehouseDb } from '@/db';
import { stockOpname } from '@/db/schema/warehouse';
import { getValidGoogleAccessToken, getGoogleTokenCookieName, isGoogleOAuthConfigured, tokenCookieOptions, clearCookieOptions, encryptTokenSet } from '@/lib/google-oauth';
import { GoogleApiError, createAndPopulateSheet } from '@/lib/google-sheets';
import { resolveReportExport, type ExportFilters } from '@/lib/report-export';
import { requireWarehouseContext } from '@/lib/warehouse-api';
import { getSessionFromCookies } from '@/lib/server-auth';
import { canViewOpnameResults } from '@/lib/user-admin';

function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get('cookie') || '';
  for (const part of header.split(/;\s*/)) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    if (k !== name) continue;
    return decodeURIComponent(part.slice(idx + 1));
  }
  return null;
}

function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, error: message, ...(extra || {}) }, { status });
}

function toNum(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}
function s(v: unknown): string { return v === null || v === undefined ? '' : String(v); }

export async function POST(request: Request) {
  try {
    if (!isGoogleOAuthConfigured(request.url)) {
      return jsonError('Integrasi Google Sheets belum dikonfigurasi di server (GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI).', 503, { code: 'GOOGLE_NOT_CONFIGURED' });
    }

    const body = await request.json().catch(() => null) as any;
    if (!body || typeof body !== 'object') return jsonError('Body JSON tidak valid.');
    // SECURITY: never accept rows from client.
    if (Array.isArray(body.rows) || Array.isArray(body.data)) {
      return jsonError('Payload tidak valid.', 400);
    }

    const entityParam = String(body.entity || '').trim().toUpperCase();
    const report = String(body.report || '').trim();
    const filters = (body.filters && typeof body.filters === 'object' ? body.filters : {}) as ExportFilters;

    if (!entityParam) return jsonError('Entity wajib diisi.');
    if (!report) return jsonError('Jenis laporan wajib diisi.');

    const tokenCookie = readCookie(request, getGoogleTokenCookieName());
    const valid = await getValidGoogleAccessToken(tokenCookie);
    if (!valid) {
      return jsonError('Akun Google belum terhubung. Hubungkan terlebih dahulu untuk melanjutkan export.', 401, { code: 'GOOGLE_NOT_CONNECTED' });
    }

    let result: { title: string; sheetName: string; headers: string[]; rows: Array<Array<string | number | boolean | null>> };

    // Special case: monitoring_so supports ALL (cross-entity) but still requires supervisor role.
    if (report === 'monitoring_so' && entityParam === 'ALL') {
      const session = await getSessionFromCookies();
      if (!session) return jsonError('Belum login.', 401);
      if (!canViewOpnameResults(session.role)) return jsonError('Akses ditolak. Hanya SPV/SUPERVISOR/HOD yang dapat mengekspor Monitoring SO.', 403);
      const periode = String(filters.periode || filters.month || '').trim();
      const rows: any[] = [];
      for (const ent of ['EPIC', 'GEA'] as const) {
        const db = getWarehouseDb(ent);
        const conds: any[] = [];
        if (periode) conds.push(eq(stockOpname.periode, periode));
        const list = await db.select().from(stockOpname).where(conds.length ? and(...conds) : undefined).orderBy(desc(stockOpname.tanggalSo), desc(stockOpname.id)).limit(20000);
        for (const r of list) rows.push({ ent, ...r });
      }
      rows.sort((a, b) => String(b.tanggalSo).localeCompare(String(a.tanggalSo)) || Number(b.id) - Number(a.id));
      result = {
        title: `Monitoring SO ALL ${periode || 'Semua'}`,
        sheetName: 'Monitoring SO',
        headers: ['Tanggal SO', 'Entitas', 'Periode', 'Kode Barang', 'Nama Barang', 'Stok Sistem', 'Stok Fisik', 'Selisih', 'Status', 'Analisa Penyebab', 'PIC'],
        rows: rows.map((r: any) => [s(r.tanggalSo), s(r.ent), s(r.periode), s(r.kodeBarang), s(r.namaBarang), toNum(r.stokSistem), toNum(r.stokFisik), toNum(r.selisih), s(r.statusRekonsiliasi), s(r.alasanSelisih), s(r.pic)]),
      };
    } else {
      const ctx = await requireWarehouseContext(entityParam);
      if (!ctx.ok) return ctx.response;
      result = await resolveReportExport(ctx, report, filters);
    }

    const out = await createAndPopulateSheet({
      accessToken: valid.tokenSet.accessToken,
      payload: {
        title: result.title,
        sheetName: result.sheetName,
        headers: result.headers,
        rows: result.rows,
      },
    });

    const res = NextResponse.json({
      ok: true,
      url: out.spreadsheetUrl,
      spreadsheetId: out.spreadsheetId,
      title: result.title,
      rowCount: out.rowCount,
      truncated: out.truncated,
      publicShared: out.publicShared,
      ...(out.warning ? { warning: out.warning } : {}),
    });

    if (valid.refreshed) {
      res.cookies.set(getGoogleTokenCookieName(), encryptTokenSet(valid.tokenSet), tokenCookieOptions());
    }
    return res;
  } catch (error: any) {
    const status = Number(error?.status) || 500;
    const message = error instanceof Error ? error.message : 'Gagal export ke Google Sheets.';
    const isGoogleAuthError =
      (error instanceof GoogleApiError && error.status === 401) ||
      (status === 401 && /invalid_grant|invalid credentials|unauth/i.test(message));
    if (isGoogleAuthError) {
      const res = NextResponse.json(
        {
          ok: false,
          error: 'GOOGLE_NOT_CONNECTED',
          message: 'Sesi Google kedaluwarsa. Silakan hubungkan ulang akun Google.',
          code: 'GOOGLE_NOT_CONNECTED',
        },
        { status: 401 }
      );
      res.cookies.set(getGoogleTokenCookieName(), '', clearCookieOptions());
      return res;
    }
    return jsonError(message, status >= 400 && status < 600 ? status : 500);
  }
}
