import { NextRequest, NextResponse } from 'next/server';
import path from 'path';
import fs from 'fs';
import sharp from 'sharp';
import QRCode from 'qrcode';
import { getSettings, validateTableExistsInDatabase } from '@/app/actions';
import { verifySessionToken } from '@/lib/session';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import { createTableQrToken } from '@/lib/qr/tableToken';

// Geometric bold vector glyphs for digits 0-9 and T, -
const DIGIT_PATHS: Record<string, string> = {
  '0': 'M 14,0 L 46,0 A 14,14 0 0,1 60,14 L 60,66 A 14,14 0 0,1 46,80 L 14,80 A 14,14 0 0,1 0,66 L 0,14 A 14,14 0 0,1 14,0 Z M 18,17 A 4,4 0 0,0 14,21 L 14,59 A 4,4 0 0,0 18,63 L 42,63 A 4,4 0 0,0 46,59 L 46,21 A 4,4 0 0,0 42,17 Z',
  '1': 'M 22,0 L 40,0 L 40,80 L 22,80 L 22,18 L 8,28 L 0,16 L 22,0 Z',
  '2': 'M 2,16 A 16,16 0 0,1 18,0 L 42,0 A 16,16 0 0,1 58,16 C 58,28 48,38 38,48 L 18,66 L 60,66 L 60,80 L 0,80 L 0,68 L 30,36 C 38,28 42,22 42,16 A 4,4 0 0,0 38,12 L 20,12 A 4,4 0 0,0 16,16 Z',
  '3': 'M 2,0 L 58,0 L 58,14 L 32,32 C 46,32 58,40 58,56 A 24,24 0 0,1 34,80 L 12,80 A 20,20 0 0,1 0,68 L 12,56 A 8,8 0 0,0 18,66 L 34,66 A 10,10 0 0,0 44,56 C 44,46 36,40 24,40 L 12,40 L 12,28 L 38,14 L 2,14 Z',
  '4': 'M 40,0 L 40,50 L 58,50 L 58,64 L 40,64 L 40,80 L 24,80 L 24,64 L 0,64 L 0,48 L 30,0 Z M 24,48 L 24,20 L 12,48 Z',
  '5': 'M 2,0 L 58,0 L 58,14 L 16,14 L 12,32 C 16,28 26,26 36,26 A 24,24 0 0,1 60,50 L 60,56 A 24,24 0 0,1 36,80 L 12,80 A 20,20 0 0,1 0,66 L 12,54 A 8,8 0 0,0 20,66 L 36,66 A 10,10 0 0,0 46,56 L 46,50 A 10,10 0 0,0 36,40 C 24,40 16,46 10,50 L 0,42 Z',
  '6': 'M 42,0 L 54,10 C 38,20 22,34 16,46 C 22,38 32,34 42,34 A 22,22 0 0,1 60,56 L 60,58 A 22,22 0 0,1 38,80 L 22,80 A 22,22 0 0,1 0,58 C 0,36 14,14 42,0 Z M 20,58 A 8,8 0 0,0 28,66 L 36,66 A 8,8 0 0,0 44,58 L 44,56 A 8,8 0 0,0 36,48 L 28,48 A 8,8 0 0,0 20,56 Z',
  '7': 'M 0,0 L 60,0 L 60,14 L 26,80 L 8,80 L 40,14 L 0,14 Z',
  '8': 'M 20,0 L 40,0 A 18,18 0 0,1 54,16 C 54,26 46,32 36,36 C 48,40 58,48 58,60 A 20,20 0 0,1 38,80 L 22,80 A 20,20 0 0,1 2,60 C 2,48 12,40 24,36 C 14,32 6,26 6,16 A 18,18 0 0,1 20,0 Z M 24,14 A 6,6 0 0,0 20,20 C 20,26 26,30 30,30 C 34,30 40,26 40,20 A 6,6 0 0,0 36,14 Z M 22,48 A 6,6 0 0,0 16,56 C 16,62 22,66 30,66 C 38,66 44,62 44,56 A 6,6 0 0,0 38,48 Z',
  '9': 'M 18,80 L 6,70 C 22,60 38,46 44,34 C 38,42 28,46 18,46 A 22,22 0 0,1 0,24 L 0,22 A 22,22 0 0,1 22,0 L 38,0 A 22,22 0 0,1 60,22 C 60,44 46,66 18,80 Z M 40,22 A 8,8 0 0,0 32,14 L 24,14 A 8,8 0 0,0 16,22 L 16,24 A 8,8 0 0,0 24,32 L 32,32 A 8,8 0 0,0 40,24 Z',
  'T': 'M 0,0 L 60,0 L 60,16 L 38,16 L 38,80 L 22,80 L 22,16 L 0,16 Z',
  '-': 'M 4,32 L 56,32 L 56,48 L 4,48 Z',
};

function getFontPath(): string | null {
  const p1 = path.join(process.cwd(), 'public', 'fonts', 'ariblk.ttf');
  if (fs.existsSync(/*turbopackIgnore: true*/ p1)) return p1;
  const p2 = path.join(process.cwd(), 'src', 'app', 'api', 'admin', 'table-qr-poster', 'ariblk.ttf');
  if (fs.existsSync(/*turbopackIgnore: true*/ p2)) return p2;
  const p3 = 'C:\\Windows\\Fonts\\ariblk.ttf';
  if (fs.existsSync(/*turbopackIgnore: true*/ p3)) return p3;
  return null;
}

async function renderTableNumber(text: string): Promise<{ buffer: Buffer; width: number; height: number }> {
  // Strategy 1: Sharp FreeType direct fontfile loading (bypasses Fontconfig)
  try {
    const fontFile = getFontPath();
    if (fontFile) {
      const buffer = await sharp({
        text: {
          text: `<span foreground="#c91818" size="115000"><b>${text}</b></span>`,
          rgba: true,
          fontfile: fontFile,
        },
      }).png().toBuffer();

      const meta = await sharp(buffer).metadata();
      if (meta.width && meta.height && meta.width > 10 && meta.height > 10) {
        return { buffer, width: meta.width, height: meta.height };
      }
    }
  } catch (err) {
    console.warn('Sharp FreeType fontfile render failed, falling back to vector SVG:', err);
  }

  // Strategy 2: Pure vector SVG geometry (100% font-independent, zero OS dependencies)
  const chars = String(text).toUpperCase().split('');
  const glyphW = 60;
  const glyphH = 80;
  const spacing = 12;
  const validChars = chars.filter((c) => DIGIT_PATHS[c]);
  const safeChars = validChars.length > 0 ? validChars : ['0', '1'];

  const totalW = safeChars.length * glyphW + (safeChars.length - 1) * spacing;
  const totalH = glyphH;

  const pathsSvg = safeChars
    .map((char, index) => {
      const xOffset = index * (glyphW + spacing);
      const d = DIGIT_PATHS[char];
      return `<path d="${d}" fill="#c91818" fill-rule="evenodd" transform="translate(${xOffset}, 0)" />`;
    })
    .join('\n');

  const svg = `<svg width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" xmlns="http://www.w3.org/2000/svg">
    ${pathsSvg}
  </svg>`;

  const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
  const meta = await sharp(buffer).metadata();
  return { buffer, width: meta.width || totalW, height: meta.height || totalH };
}

export async function GET(req: NextRequest) {
  try {
    const clientIp = getClientIp(req);
    const rl = checkRateLimit(`qr_poster:${clientIp}`, 30, 60);
    if (!rl.success) {
      return NextResponse.json(
        { error: `Too many poster requests. Please wait ${rl.resetSeconds} seconds.` },
        { status: 429 }
      );
    }

    const authCookie = req.cookies.get('admin_session');
    const isValid = await verifySessionToken(authCookie?.value);
    if (!isValid) {
      return NextResponse.json(
        { error: 'Unauthorized: Admin authentication required to generate posters' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(req.url);
    const tableParam = searchParams.get('table') || '1';
    const tableNum = Math.max(1, parseInt(tableParam, 10) || 1);
    const download = searchParams.get('download') === '1' || searchParams.get('download') === 'true';

    // Validate that the table exists in the database before generating QR token
    const tableExists = await validateTableExistsInDatabase(String(tableNum), tableNum, true);
    if (!tableExists) {
      return NextResponse.json(
        { error: 'Invalid table number. Table not found or unavailable.' },
        { status: 400 }
      );
    }

    // Format table number with leading zero if single digit: e.g. "01", "05", "12"
    const formattedTable = tableNum < 10 ? `0${tableNum}` : `${tableNum}`;

    // Determine target URL for ordering
    const host = req.headers.get('host') || 'localhost:3000';
    const protocol = req.headers.get('x-forwarded-proto') || (host.includes('localhost') ? 'http' : 'https');
    const origin = `${protocol}://${host}`;
    const qrToken = createTableQrToken(tableNum);
    const targetUrl = `${origin}/menu?table=${tableNum}&qr=${qrToken}`;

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

    // 2. Render Table Number Image (FreeType Fontfile + Vector SVG Fallback)
    const textImage = await renderTableNumber(formattedTable);

    // Center inside white box: Center X = 718, Center Y = 1315
    const textLeft = Math.round(718 - textImage.width / 2);
    const textTop = Math.round(1315 - textImage.height / 2);

    // 3. Composite onto template
    // Template dimensions: 1024 x 1536
    // QR location: center (512, 960), width 440 -> left = 292, top = 740
    // Table text location: center (718, 1315)
    const compositeBuffer = await sharp(templatePath)
      .composite([
        { input: qrBuffer, left: 292, top: 740 },
        { input: textImage.buffer, left: textLeft, top: textTop },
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
