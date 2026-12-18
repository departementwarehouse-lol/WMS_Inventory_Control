import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import { dbMaster } from '@/db';
import { users } from '@/db/schema/master';
import { normalizeWarehouseScope } from '@/lib/auth';
import { canManageUsers, isValidUsername, normalizeNamaLengkap, normalizeUserRole, normalizeUsername } from '@/lib/user-admin';
import { getSessionFromCookies } from '@/lib/server-auth';

export async function POST(request: Request) {
  const session = await getSessionFromCookies();
  if (!session) return NextResponse.json({ ok: false, error: 'Belum login.' }, { status: 401 });
  if (!canManageUsers(session.role)) return NextResponse.json({ ok: false, error: 'Akses ditolak. Hanya SPV/SUPERVISOR/HOD/SUPER_ADMIN yang dapat import user.' }, { status: 403 });

  try {
    const body = await request.json().catch(() => null) as { rows?: Array<Record<string, unknown>> } | null;
    const rows = Array.isArray(body?.rows) ? body!.rows : null;
    if (!rows) return NextResponse.json({ ok: false, error: 'Body JSON tidak valid. Harus berisi { rows: [...] }.' }, { status: 400 });
    if (rows.length === 0) return NextResponse.json({ ok: false, error: 'Tidak ada baris untuk diimport.' }, { status: 400 });
    if (rows.length > 1000) return NextResponse.json({ ok: false, error: 'Maksimal 1000 baris per import.' }, { status: 400 });

    let success = 0;
    const errors: Array<{ row: number; email?: string; error: string }> = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] ?? {};
      const email = String(r.email ?? '').trim().toLowerCase();
      const nama = normalizeNamaLengkap(r.nama);
      const role = normalizeUserRole(r.role);
      const scope = normalizeWarehouseScope(r.warehouse_scope);
      const password = String(r.password_awal ?? r.password ?? '');

      if (!email) { errors.push({ row: i + 2, error: 'email wajib diisi.' }); continue; }
      // Skema saat ini memakai username (bukan email); email dipetakan ke bagian lokalnya.
      const username = normalizeUsername(email.includes('@') ? email.split('@')[0] : email);
      if (!isValidUsername(username)) { errors.push({ row: i + 2, email, error: `Username hasil email "${username}" tidak valid (3-50 huruf kecil/angka/._-).` }); continue; }
      if (!nama || nama.length < 2) { errors.push({ row: i + 2, email, error: 'nama wajib diisi (min 2 karakter).' }); continue; }
      if (!role) { errors.push({ row: i + 2, email, error: 'role tidak valid.' }); continue; }
      if (scope !== 'ALL' && scope !== 'EPIC' && scope !== 'GEA') { errors.push({ row: i + 2, email, error: 'warehouse_scope harus GEA, EPIC, atau ALL.' }); continue; }
      if (password.length < 6) { errors.push({ row: i + 2, email, error: 'password_awal minimal 6 karakter.' }); continue; }

      try {
        const dup = await dbMaster.select({ id: users.id }).from(users).where(eq(users.username, username)).limit(1);
        if (dup[0]) { errors.push({ row: i + 2, email, error: `User ${username} sudah terdaftar.` }); continue; }
        const passwordHash = await bcrypt.hash(password, 10);
        await dbMaster.insert(users).values({ username, passwordHash, namaLengkap: nama, role, warehouseScope: scope, aktif: true });
        success += 1;
      } catch (insertError) {
        errors.push({ row: i + 2, email, error: insertError instanceof Error ? insertError.message : 'Gagal menyimpan baris.' });
      }
    }

    return NextResponse.json({ ok: true, summary: { success, failed: errors.length }, errors });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    return NextResponse.json({ ok: false, error: 'Gagal import user.', detail: process.env.NODE_ENV === 'production' ? undefined : message }, { status: 500 });
  }
}
