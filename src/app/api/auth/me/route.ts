import { NextResponse } from 'next/server';

import { getSessionFromCookies } from '@/lib/server-auth';

export async function GET() {
  try {
    const session = await getSessionFromCookies();
    if (!session) {
      return NextResponse.json(
        { ok: false, error: 'Belum login.' },
        { status: 401 }
      );
    }

    return NextResponse.json({
      ok: true,
      user: {
        id: session.id,
        username: session.username,
        namaLengkap: session.namaLengkap,
        role: session.role,
        warehouseScope: session.warehouseScope,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    const isConfigError = message.includes('SESSION_SECRET');
    return NextResponse.json(
      {
        ok: false,
        error: isConfigError ? 'Konfigurasi server belum lengkap.' : 'Gagal memeriksa sesi.',
      },
      { status: 500 }
    );
  }
}
