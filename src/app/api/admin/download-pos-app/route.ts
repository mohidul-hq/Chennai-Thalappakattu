import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { getSettings } from '@/app/actions';
import { buildWindowsAppPackage } from '@/lib/zip/buildWindowsAppPackage';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';

function safeCompare(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function POST(req: NextRequest) {
  try {
    const clientIp = getClientIp(req);
    const rl = checkRateLimit(`maint_dl:${clientIp}`, 10, 600);
    if (!rl.success) {
      return NextResponse.json(
        { error: `Too many attempts. Please try again in ${rl.resetSeconds} seconds.` },
        { status: 429 }
      );
    }

    const body = await req.json();
    const { password, webAppUrl } = body || {};

    const envPass = process.env.MAINTENANCE_PASSWORD;
    if (!envPass || !safeCompare(password, envPass)) {
      return NextResponse.json({ error: 'Invalid maintenance password' }, { status: 401 });
    }

    if (!webAppUrl || typeof webAppUrl !== 'string') {
      return NextResponse.json({ error: 'A valid Web App URL is required' }, { status: 400 });
    }

    const settings = await getSettings();
    const hotelName = (settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS';

    const zipBuffer = buildWindowsAppPackage({
      webAppUrl,
      hotelName,
    });

    const safeFilename = `${hotelName.replace(/[^a-zA-Z0-9_-]/g, '_')}_POS_Client.zip`;

    return new Response(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${safeFilename}"`,
        'Content-Length': zipBuffer.length.toString(),
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  } catch (err: any) {
    console.error('Error generating Windows POS package:', err);
    return NextResponse.json({ error: err.message || 'Failed to build Windows POS app' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const clientIp = getClientIp(req);
    const rl = checkRateLimit(`maint_dl:${clientIp}`, 10, 600);
    if (!rl.success) {
      return NextResponse.json(
        { error: `Too many attempts. Please try again in ${rl.resetSeconds} seconds.` },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(req.url);
    const password = searchParams.get('password');
    const webAppUrl = searchParams.get('webAppUrl') || searchParams.get('url');

    const envPass = process.env.MAINTENANCE_PASSWORD;
    if (!envPass || !safeCompare(password, envPass)) {
      return NextResponse.json({ error: 'Invalid maintenance password' }, { status: 401 });
    }

    if (!webAppUrl) {
      return NextResponse.json({ error: 'Missing Web App URL parameter' }, { status: 400 });
    }

    const settings = await getSettings();
    const hotelName = (settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS';

    const zipBuffer = buildWindowsAppPackage({
      webAppUrl,
      hotelName,
    });

    const safeFilename = `${hotelName.replace(/[^a-zA-Z0-9_-]/g, '_')}_POS_Client.zip`;

    return new Response(new Uint8Array(zipBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${safeFilename}"`,
        'Content-Length': zipBuffer.length.toString(),
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  } catch (err: any) {
    console.error('Error downloading Windows POS package:', err);
    return NextResponse.json({ error: err.message || 'Download failed' }, { status: 500 });
  }
}
