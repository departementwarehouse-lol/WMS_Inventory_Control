import { NextResponse } from 'next/server';

import { clearSessionCookie } from '@/lib/server-auth';

export async function POST() {
  try {
    await clearSessionCookie();
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Gagal logout.' },
      { status: 500 }
    );
  }
}
