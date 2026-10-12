import { NextRequest, NextResponse } from 'next/server';
import { getSettings } from '@/app/actions';
import { generateWindowsPOSBat } from '@/lib/printer/buildWindowsBat';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { password, webAppUrl } = body || {};

    const envPass = process.env.MAINTENANCE_PASSWORD;
    if (!envPass || password !== envPass) {
      return NextResponse.json({ error: 'Invalid maintenance password' }, { status: 401 });
    }

    if (!webAppUrl || typeof webAppUrl !== 'string') {
      return NextResponse.json({ error: 'A valid Web App URL is required' }, { status: 400 });
    }

    const settings = await getSettings();
    const hotelName = (settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS';

    const batContent = generateWindowsPOSBat({
      webAppUrl,
      hotelName,
    });

    const safeFilename = `${hotelName.replace(/[^a-zA-Z0-9_-]/g, '_')}-POS.bat`;
    // Windows Batch files must use CRLF line breaks
    const crlfContent = batContent.replace(/\r?\n/g, '\r\n');

    return new Response(crlfContent, {
      status: 200,
      headers: {
        'Content-Type': 'application/x-bat; charset=utf-8',
        'Content-Disposition': `attachment; filename="${safeFilename}"`,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  } catch (err: any) {
    console.error('Error generating Windows POS bat file:', err);
    return NextResponse.json({ error: err.message || 'Failed to generate Windows POS bat file' }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const password = searchParams.get('password');
    const webAppUrl = searchParams.get('webAppUrl') || searchParams.get('url');

    const envPass = process.env.MAINTENANCE_PASSWORD;
    if (!envPass || password !== envPass) {
      return NextResponse.json({ error: 'Invalid maintenance password' }, { status: 401 });
    }

    if (!webAppUrl) {
      return NextResponse.json({ error: 'Missing Web App URL parameter' }, { status: 400 });
    }

    const settings = await getSettings();
    const hotelName = (settings?.restaurantName && settings.restaurantName !== 'Shifa Hotel' && settings.restaurantName !== 'SHIFA HOTEL') ? settings.restaurantName : 'Hotel POS';

    const batContent = generateWindowsPOSBat({
      webAppUrl,
      hotelName,
    });

    const safeFilename = `${hotelName.replace(/[^a-zA-Z0-9_-]/g, '_')}-POS.bat`;
    const crlfContent = batContent.replace(/\r?\n/g, '\r\n');

    return new Response(crlfContent, {
      status: 200,
      headers: {
        'Content-Type': 'application/x-bat; charset=utf-8',
        'Content-Disposition': `attachment; filename="${safeFilename}"`,
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  } catch (err: any) {
    console.error('Error downloading Windows POS bat file:', err);
    return NextResponse.json({ error: err.message || 'Download failed' }, { status: 500 });
  }
}
