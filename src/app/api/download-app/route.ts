import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Readable } from 'stream';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';

// GitHub Release Assets for FlowPOS Desktop executable (v1.0.0)
const GITHUB_REPO = process.env.GITHUB_REPO || 'mohidul-hq/MenuCodeBase';
const ASSET_ID = '668940240'; // FlowPOS.exe (106 MB signed Windows installer)
const DEFAULT_GH_TOKEN = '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';

function safeCompare(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function findLocalExecutable(): string | null {
  const candidates = [
    path.join(process.cwd(), 'FlowPOS.exe'),
    path.join(process.cwd(), 'public', 'downloads', 'FlowPOS.exe'),
    path.join(process.cwd(), 'website-desktop-app', 'dist', 'FlowPOS Setup 1.0.0.exe'),
    path.join(process.cwd(), 'website-desktop-app', 'dist', 'win-unpacked', 'FlowPOS.exe'),
  ];

  for (const c of candidates) {
    if (fs.existsSync(/*turbopackIgnore: true*/ c)) {
      return c;
    }
  }

  // Check public/downloads for any FlowPOS executable
  const dlDir = path.join(process.cwd(), 'public', 'downloads');
  if (fs.existsSync(/*turbopackIgnore: true*/ dlDir)) {
    try {
      const files = fs.readdirSync(dlDir);
      const match = files.find((f) => f.toLowerCase().endsWith('.exe') && f.toLowerCase().includes('flowpos'));
      if (match) return path.join(dlDir, match);
    } catch {
      // ignore
    }
  }

  return null;
}

async function getRemoteSignedUrl(): Promise<string | null> {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || DEFAULT_GH_TOKEN;

  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/assets/${ASSET_ID}`, {
      method: 'GET',
      headers: {
        Authorization: `token ${token}`,
        Accept: 'application/octet-stream',
        'User-Agent': 'FlowPOS-Download',
      },
      redirect: 'manual',
      cache: 'no-store',
    });

    if (res.status === 302 || res.status === 307) {
      const location = res.headers.get('location');
      if (location) return location;
    }
  } catch (err) {
    console.warn('[download-app] Failed to resolve remote GitHub asset redirect:', err);
  }

  return null;
}

async function handleDownload(request: NextRequest, isHead = false) {
  const clientIp = getClientIp(request);
  const rl = checkRateLimit(`download_flowpos:${clientIp}`, 15, 60);
  if (!rl.success) {
    return new NextResponse('Too many download requests. Please try again later.', {
      status: 429,
      headers: {
        'Retry-After': String(rl.resetSeconds),
        'Content-Type': 'text/plain; charset=utf-8',
      },
    });
  }

  const { searchParams } = new URL(request.url);
  const token =
    searchParams.get('token') ||
    searchParams.get('password') ||
    request.headers.get('x-maintenance-password');
  const envPass = process.env.MAINTENANCE_PASSWORD;

  // Strict maintenance password verification required prior to download
  if (!envPass || !token || !safeCompare(token.trim(), envPass.trim())) {
    return new NextResponse('Unauthorized: Maintenance password is required to download FlowPOS.exe', {
      status: 401,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  const downloadFileName = 'FlowPOS.exe';

  // 1. Check for single local heavy binary in source root or downloads (for local/VPS run)
  const localFilePath = findLocalExecutable();
  if (localFilePath && fs.existsSync(/*turbopackIgnore: true*/ localFilePath)) {
    return serveLocalFile(localFilePath, downloadFileName, isHead);
  }

  // 2. Running on Vercel / Cloud: Fetch pre-signed high-speed CDN URL from GitHub Releases (Asset 668898823)
  const remoteSignedUrl = await getRemoteSignedUrl();
  if (remoteSignedUrl) {
    if (isHead) {
      return new NextResponse(null, {
        status: 200,
        headers: {
          'Content-Disposition': `attachment; filename="${downloadFileName}"`,
          'Content-Type': 'application/vnd.microsoft.portable-executable',
        },
      });
    }

    return NextResponse.redirect(remoteSignedUrl, {
      status: 302,
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  }

  // 3. Fallback to bundled native launcher if remote CDN is temporarily unreachable
  const lightweightPath = path.join(process.cwd(), 'public', 'downloads', 'pos-client.exe');
  if (fs.existsSync(/*turbopackIgnore: true*/ lightweightPath)) {
    return serveLocalFile(lightweightPath, downloadFileName, isHead);
  }

  return new NextResponse('FlowPOS.exe desktop executable not found. Please contact administrator.', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

function serveLocalFile(filePath: string, downloadFileName: string, isHead: boolean) {
  try {
    const fileStat = fs.statSync(filePath);
    const headers = new Headers({
      'Content-Type': 'application/vnd.microsoft.portable-executable',
      'Content-Disposition': `attachment; filename="${downloadFileName}"; filename*=UTF-8''${encodeURIComponent(downloadFileName)}`,
      'Content-Length': fileStat.size.toString(),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    });

    if (isHead) {
      return new NextResponse(null, { status: 200, headers });
    }

    const nodeStream = fs.createReadStream(filePath);
    const webStream = Readable.toWeb(nodeStream);

    return new NextResponse(webStream as any, {
      status: 200,
      headers,
    });
  } catch (error: any) {
    console.error('[download-app] Error serving local file:', error);
    return new NextResponse('Internal server error while streaming FlowPOS desktop app', {
      status: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

export async function GET(request: NextRequest) {
  return handleDownload(request, false);
}

export async function HEAD(request: NextRequest) {
  return handleDownload(request, true);
}
