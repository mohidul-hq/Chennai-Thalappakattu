import { NextRequest, NextResponse } from 'next/server';
import { getMongoDb, isMongoConfigured } from '@/lib/db/mongodb';
import { isQrReady, type QrReadinessRecord } from '@/lib/qr/readiness';

export const dynamic = 'force-dynamic';

function outletId(req: NextRequest): string {
  return String(req.headers.get('x-outlet-id') || process.env.RESTAURANT_ID || 'shifa-hotel').trim();
}

export async function POST(req: NextRequest) {
  const secret = process.env.FLOWPOS_HEARTBEAT_SECRET;
  if (secret && req.headers.get('x-flowpos-heartbeat-secret') !== secret) {
    return NextResponse.json({ success: false, error: 'Unauthorized heartbeat' }, { status: 401 });
  }

  let body: Partial<QrReadinessRecord>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid heartbeat payload' }, { status: 400 });
  }

  const record: QrReadinessRecord = {
    posReady: body.posReady === true,
    sqliteHealthy: body.sqliteHealthy === true,
    qrReceiverHealthy: body.qrReceiverHealthy === true,
    relevantPrinterHealthy: body.relevantPrinterHealthy !== false,
    updatedAt: Date.now(),
  };

  if (isMongoConfigured()) {
    const db = await getMongoDb();
    if (!db) {
      return NextResponse.json({ success: false, error: 'Database unavailable' }, { status: 503 });
    }
    await db.collection('_qr_readiness').updateOne(
      { outletId: outletId(req) },
      { $set: { ...record, outletId: outletId(req) } },
      { upsert: true },
    );
  }

  return NextResponse.json({ success: true, ready: isQrReady(record) });
}

export async function GET(req: NextRequest) {
  if (isMongoConfigured()) {
    const db = await getMongoDb();
    if (!db) {
      return NextResponse.json({ ready: false, record: null }, { status: 503 });
    }
    const record = await db.collection<QrReadinessRecord & { outletId: string }>(
      '_qr_readiness',
    ).findOne({ outletId: outletId(req) });
    if (record) {
      const { posReady, sqliteHealthy, qrReceiverHealthy, relevantPrinterHealthy, updatedAt } = record;
      const readiness: QrReadinessRecord = {
        posReady,
        sqliteHealthy,
        qrReceiverHealthy,
        relevantPrinterHealthy,
        updatedAt,
      };
      return NextResponse.json({ ready: isQrReady(readiness), record: readiness });
    }
  }

  return NextResponse.json({ ready: false, record: null });
}
