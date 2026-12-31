import { NextRequest, NextResponse } from 'next/server';
import { verifySessionToken } from '@/lib/session';
import {
  incrementPosStreamCount,
  listPendingWaiterCalls,
  subscribePosWaiterCalls,
  touchPosPresence,
  type WaiterCallRecord,
} from '@/lib/waiterCall/waiterCallStore';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const isAdmin = await verifySessionToken(req.cookies.get('admin_session')?.value);
  if (!isAdmin) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const outletId = String(process.env.RESTAURANT_ID || 'shifa-hotel').trim();
  const encoder = new TextEncoder();

  let cleanup: (() => void) | null = null;

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      const send = (event: string, data: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          closed = true;
        }
      };

      incrementPosStreamCount(outletId, 1);
      await touchPosPresence(outletId);

      // Deliver any currently pending, non-expired waiter calls immediately
      const pending = await listPendingWaiterCalls(outletId);
      for (const call of pending) {
        send('waiter_call', call);
      }

      const unsub = subscribePosWaiterCalls(outletId, (record: WaiterCallRecord) => {
        send('waiter_call', record);
      });

      const keepalive = setInterval(() => {
        touchPosPresence(outletId).catch(() => {});
        send('ping', { ts: Date.now() });
      }, 20_000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        clearInterval(keepalive);
        unsub();
        incrementPosStreamCount(outletId, -1);
      };

      req.signal.addEventListener('abort', () => {
        cleanup?.();
        try { controller.close(); } catch {}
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
