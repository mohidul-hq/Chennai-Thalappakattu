import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import fs from 'fs';
import sharp from 'sharp';
import QRCode from 'qrcode';
import { getSettings } from '@/app/actions';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const tableParam = searchParams.get('table') || '1';
    const tableNum = Math.max(1, parseInt(tableParam, 10) || 1);
    const download = searchParams.get('download') === '1' || searchParams.get('download') === 'true';

    // Format table number with leading zero if single digit: e.g. "01", "05", "12"
    const formattedTable = tableNum < 10 ? `0${tableNum}` : `${tableNum}`;

    // Determine target URL for ordering
    const host = req.headers.get('host') || 'localhost:3000';
    const protocol = req.headers.get('x-forwarded-proto') || (host.includes('localhost') ? 'http' : 'https');
    const origin = `${protocol}://${host}`;
    const targetUrl = `${origin}/menu?table=${tableNum}`;

    // Check template image path
    const primaryPath = path.join(process.cwd(), 'public', 'downloads', 'table-qr-template.png');
    const fallbackPath = path.join(process.cwd(), 'public', 'downloads', 'Scan to Order_ Quick Service.png');
    const templatePath = fs.existsSync(primaryPath) ? primaryPath : fallbackPath;

    if (!fs.existsSync(templatePath)) {
      return NextResponse.json({ error: 'Poster template image not found' }, { status: 404 });
    }

    // 1. Generate high-resolution scannable QR Code buffer
    const qrBuffer = await QRCode.toBuffer(targetUrl, {
      width: 440,
      margin: 1,
      errorCorrectionLevel: 'H',
      color: { dark: '#0f172a', light: '#ffffff' },
    });

    // 2. Generate SVG for Table Number text centered in white box
    // Center X = 718, Center Y = 1315
    const tableTextSvg = Buffer.from(`
      <svg width="380" height="110" viewBox="0 0 380 110" xmlns="http://www.w3.org/2000/svg">
        <text x="190" y="80" font-family="'Arial Black', Impact, 'Segoe UI Black', sans-serif" font-size="76" font-weight="900" fill="#c91818" text-anchor="middle" letter-spacing="2">
          ${formattedTable}
        </text>
      </svg>
    `);

    // 3. Composite onto template
    // Template dimensions: 1024 x 1536
    // QR location: center (512, 960), width 440 -> left = 292, top = 740
    // Table text location: center (718, 1315), width 380, height 110 -> left = 528, top = 1260
    const compositeBuffer = await sharp(templatePath)
      .composite([
        { input: qrBuffer, left: 292, top: 740 },
        { input: tableTextSvg, left: 528, top: 1260 },
      ])
      .png({ quality: 95 })
      .toBuffer();

    const headers = new Headers();
    headers.set('Content-Type', 'image/png');
    headers.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');

    if (download) {
      headers.set(
        'Content-Disposition',
        `attachment; filename="Table_${formattedTable}_Scan_To_Order.png"`
      );
    } else {
      headers.set(
        'Content-Disposition',
        `inline; filename="Table_${formattedTable}_Scan_To_Order.png"`
      );
    }

    return new NextResponse(new Uint8Array(compositeBuffer), {
      status: 200,
      headers,
    });
  } catch (error: any) {
    console.error('Error generating table QR poster:', error);
    return NextResponse.json(
      { error: 'Failed to generate table poster', details: error?.message },
      { status: 500 }
    );
  }
}
