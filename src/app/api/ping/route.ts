import { NextRequest, NextResponse } from 'next/server';
import { isMongoConfigured, pingMongoHealth } from '@/lib/db/mongodb';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const dbConfigured = isMongoConfigured();
  const dbConnected = dbConfigured ? await pingMongoHealth(2500) : true;
  const strictDb = req.nextUrl.searchParams.get('strictDb') === '1';

  return NextResponse.json(
    {
      ok: true,
      dbConfigured,
      dbConnected,
      timestamp: Date.now(),
    },
    {
      status: strictDb && !dbConnected ? 503 : 200,
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
      },
    }
  );
}

export async function HEAD() {
  return new NextResponse(null, {
    status: 200,
    headers: {
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0',
    },
  });
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Allow': 'GET, HEAD, OPTIONS',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    },
  });
}
