import { NextRequest, NextResponse } from 'next/server';
import { getOrderStatus } from '@/app/actions';
import { getWaiterCall, subscribeRequestStatus } from '@/lib/waiterCall/waiterCallStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const requestId = String(searchParams.get('requestId') || '').trim();
  const orderId = String(searchParams.get('orderId') || '').trim();
  const token = String(searchParams.get('token') || '').trim();

  if (!requestId || !orderId || !token) {
    return NextResponse.json({ error: 'requestId, orderId, and token are required' }, { status: 400 });
  }

  const orderRes = await getOrderStatus(orderId, token);
  if (!orderRes?.success) {
    return NextResponse.json({ error: 'Unauthorized session' }, { status: 403 });
  }

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const closeStream = () => {
        if (closed) return;
        closed = true;
        cleanup?.();
        try { controller.close(); } catch {}
      };
      const send = (data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: status\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closeStream();
        }
      };

      const current = await getWaiterCall(requestId);
      if (!current) {
        send({ requestId, status: 'expired' });
        closeStream();
        return;
      }

      send({
        requestId: current.requestId,
        status: current.status,
        deliveredAt: current.deliveredAt,
      });

      if (current.status !== 'pending') {
        closeStream();
        return;
      }

      const unsub = subscribeRequestStatus(requestId, (updated) => {
        send({
          requestId: updated.requestId,
          status: updated.status,
          deliveredAt: updated.deliveredAt,
        });
        if (updated.status !== 'pending') {
          closeStream();
        }
      });

      // Fallback expiry timer so the customer never hangs in pending forever
      const remainingMs = Math.max(1000, Math.min(20_000, current.expiresAt - Date.now()));
      const expiryTimer = setTimeout(async () => {
        const latest = await getWaiterCall(requestId);
        if (latest && latest.status === 'delivered') {
          send({ requestId: latest.requestId, status: 'delivered', deliveredAt: latest.deliveredAt });
        } else {
          send({ requestId, status: latest?.status === 'unavailable' ? 'unavailable' : 'expired' });
        }
        closeStream();
      }, remainingMs);

      cleanup = () => {
        clearTimeout(expiryTimer);
        unsub();
      };

      req.signal.addEventListener('abort', () => {
        closeStream();
      });
    },
    cancel() {
      cleanup?.();
    },
  });

  return new NextResponse(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}
