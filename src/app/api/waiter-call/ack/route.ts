import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken } from '@/lib/session';
import { acknowledgeWaiterCall, touchPosPresence } from '@/lib/waiterCall/waiterCallStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const isAdmin = await verifySessionToken(req.cookies.get('admin_session')?.value);
  if (!isAdmin) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid JSON' }, { status: 400 });
  }

  const requestId = String(body?.requestId || '').trim();
  if (!requestId) {
    return NextResponse.json({ success: false, error: 'requestId is required' }, { status: 400 });
  }

  const outletId = String(process.env.RESTAURANT_ID || 'shifa-hotel').trim();
  await touchPosPresence(outletId);

  const updated = await acknowledgeWaiterCall(requestId, outletId);
  if (!updated) {
    return NextResponse.json({ success: false, error: 'Waiter call not found' }, { status: 404 });
  }

  return NextResponse.json({
    success: true,
    requestId: updated.requestId,
    status: updated.status,
    deliveredAt: updated.deliveredAt,
  });
}
