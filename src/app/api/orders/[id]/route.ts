import { NextRequest, NextResponse } from 'next/server';
import { getOrderStatus } from '@/app/actions';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    if (!id) {
      return NextResponse.json({ error: 'Order ID is required' }, { status: 400 });
    }

    const { searchParams } = new URL(req.url);
    const token = searchParams.get('token') || req.headers.get('x-order-token') || undefined;

    const res = await getOrderStatus(id, token);
    if (!res.success) {
      if ((res as any).isUnauthorized) {
        return NextResponse.json(
          { error: 'Unauthorized: Access restricted to the customer who placed this order' },
          { status: 403 }
        );
      }
      return NextResponse.json({ error: res.error || 'Order not found' }, { status: 404 });
    }

    return NextResponse.json(res, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'Pragma': 'no-cache',
        'Expires': '0',
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Server error' }, { status: 500 });
  }
}
