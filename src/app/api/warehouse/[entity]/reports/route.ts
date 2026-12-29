import { NextResponse } from 'next/server';

import { requireWarehouseContext } from '@/lib/warehouse-api';
import { buildWarehouseReport } from '@/lib/warehouse-report';

export async function GET(
  request: Request,
  { params }: { params: Promise<{ entity: string }> }
) {
  try {
    const { entity: entityParam } = await params;
    const ctx = await requireWarehouseContext(entityParam);
    if (!ctx.ok) return ctx.response;
    const url = new URL(request.url);
    return await buildWarehouseReport(ctx, url.searchParams);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    console.error('[reports] GET failed:', error);
    return NextResponse.json(
      { ok: false, error: 'Gagal memuat laporan terpadu.', detail: process.env.NODE_ENV === 'production' ? undefined : message },
      { status: 500 }
    );
  }
}
