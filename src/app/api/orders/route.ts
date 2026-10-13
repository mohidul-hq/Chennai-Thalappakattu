import { NextRequest, NextResponse } from 'next/server';
import { placeOrderCore } from '@/app/actions';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { orderData, idempotencyKey } = body || {};

    const isAdmin = req.cookies.get('admin_session')?.value === 'authenticated';
    const result = await placeOrderCore(orderData, idempotencyKey, isAdmin);

    if (!result.success) {
      return NextResponse.json(result, { status: 400 });
    }

    return NextResponse.json(result, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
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
