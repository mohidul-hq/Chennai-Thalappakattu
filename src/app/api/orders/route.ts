import { NextRequest, NextResponse } from 'next/server';
import { placeOrderCore } from '@/app/actions';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    // Basic protection against oversized payloads
    const contentLength = req.headers.get('content-length');
    if (contentLength && parseInt(contentLength, 10) > 256 * 1024) {
      return NextResponse.json(
        { success: false, error: 'Payload too large. Maximum request size is 256KB.' },
        { status: 413 }
      );
    }

    let body: any;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { success: false, error: 'Malformed JSON payload' },
        { status: 400 }
      );
    }

    const { orderData, idempotencyKey } = body || {};

    if (!orderData || typeof orderData !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Order details are required' },
        { status: 400 }
      );
    }

    const isAdmin = req.cookies.get('admin_session')?.value === 'authenticated';
    const result = await placeOrderCore(orderData, idempotencyKey, isAdmin);

    if (!result.success) {
      return NextResponse.json(result, { status: 400 });
    }

    return NextResponse.json(result, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
      },
    });
  } catch (err: any) {
    console.error('API /api/orders error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to place order' },
      { status: 500 }
    );
  }
}
