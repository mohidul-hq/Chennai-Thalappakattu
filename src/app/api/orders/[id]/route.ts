import { NextRequest, NextResponse } from 'next/server';
import { getOrderStatus } from '@/app/actions';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const clientIp = getClientIp(req);

    // Rate limiting: max 90 status polling requests per 60 seconds per IP
    const rl = checkRateLimit(`order_status:${clientIp}`, 90, 60);
    if (!rl.success) {
      return NextResponse.json(
        { error: 'Too many status check requests. Please slow down.' },
        {
          status: 429,
          headers: {
            'Retry-After': String(rl.resetSeconds),
            'X-RateLimit-Limit': String(rl.limit),
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': String(rl.resetSeconds),
          },
        }
      );
    }

    const rawId = (await params)?.id;
    const id = rawId ? decodeURIComponent(rawId).trim().slice(0, 80) : '';
    if (!id) {
      return NextResponse.json({ error: 'Order ID is required' }, { status: 400 });
    }

    const { searchParams } = new URL(req.url);
    const token = searchParams.get('token')?.trim() || req.headers.get('x-order-token')?.trim() || undefined;

    const res = await getOrderStatus(id, token);
    if (!res.success) {
      const isForbidden = res.error?.toLowerCase().includes('token') || res.error?.toLowerCase().includes('unauthorized');
      return NextResponse.json({ error: res.error || 'Order not found' }, { status: isForbidden ? 403 : 404 });
    }

    return NextResponse.json(res, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
        'X-Content-Type-Options': 'nosniff',
        'X-RateLimit-Limit': String(rl.limit),
        'X-RateLimit-Remaining': String(rl.remaining),
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Server error' }, { status: 500 });
  }
}
