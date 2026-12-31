import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken } from '@/lib/session';
import { createTableQrToken } from '@/lib/qr/tableToken';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const authCookie = req.cookies.get('admin_session');
  const isValid = await verifySessionToken(authCookie?.value);
  if (!isValid) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const count = Math.max(1, Math.min(200, parseInt(searchParams.get('count') || '10', 10) || 10));

  const tokens: Record<number, string> = {};
  for (let i = 1; i <= count; i += 1) {
    tokens[i] = createTableQrToken(i);
  }

  return NextResponse.json({ success: true, tokens });
}
