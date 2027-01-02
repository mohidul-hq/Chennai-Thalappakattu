import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { Readable, PassThrough } from 'stream';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';

// GitHub Release Assets fallback
const GITHUB_REPO = process.env.GITHUB_REPO || 'mohidul-hq/Chennai-Thalappakattu';
const ASSET_ID = '668940240';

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
    path.join(process.cwd(), 'website-desktop-app', 'dist', 'FlowPOS Setup 3.0.7.exe'),
    path.join(process.cwd(), 'website-desktop-app', 'dist', 'FlowPOS Setup 3.0.6.exe'),
    path.join(process.cwd(), 'website-desktop-app', 'dist', 'FlowPOS Setup 3.0.5.exe'),
    path.join(process.cwd(), 'website-desktop-app', 'dist', 'FlowPOS Setup 3.0.4.exe'),
    path.join(process.cwd(), 'website-desktop-app', 'dist', 'FlowPOS Setup 3.0.3.exe'),
    path.join(process.cwd(), 'website-desktop-app', 'dist', 'FlowPOS Setup 3.0.2.exe'),
    path.join(process.cwd(), 'website-desktop-app', 'dist', 'FlowPOS Setup 3.0.1.exe'),
    path.join(process.cwd(), 'website-desktop-app', 'dist', 'FlowPOS Setup 3.0.0.exe'),
    path.join(process.cwd(), 'website-desktop-app', 'dist', 'FlowPOS Setup 1.1.0.exe'),
    path.join(process.cwd(), 'website-desktop-app', 'dist', 'FlowPOS Setup 1.0.0.exe'),
    path.join(process.cwd(), 'website-desktop-app', 'dist', 'win-unpacked', 'FlowPOS.exe'),
  ];

  for (const c of candidates) {
    if (fs.existsSync(/*turbopackIgnore: true*/ c)) {
      return c;
    }
  }

  return null;
}

function findMultiPartFiles(): string[] | null {
  const parts = [
    path.join(process.cwd(), 'public', 'downloads', 'flowpos-core.part1'),
    path.join(process.cwd(), 'public', 'downloads', 'flowpos-core.part2'),
    path.join(process.cwd(), 'public', 'downloads', 'flowpos-core.part3'),
  ];

  if (parts.every((p) => fs.existsSync(/*turbopackIgnore: true*/ p))) {
    return parts;
  }

  return null;
}

async function getRemoteSignedUrl(): Promise<string | null> {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;

  const headers: Record<string, string> = {
    Accept: 'application/octet-stream',
    'User-Agent': 'FlowPOS-Download',
  };
  if (token) {
    headers['Authorization'] = `token ${token}`;
  }

  const resolveAsset = async (assetId: number | string): Promise<string | null> => {
    try {
      const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/assets/${assetId}`, {
        method: 'GET',
        headers,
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
  };

  // 1. Preferred: resolve the installer from the latest published GitHub Release
  //    (matches "FlowPOS Setup x.y.z.exe" / "FlowPOS-Setup-x.y.z.exe")
  try {
    const rel = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: { ...headers, Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
    if (rel.ok) {
      const data = await rel.json();
      const assets: Array<{ id: number; name: string }> = Array.isArray(data?.assets) ? data.assets : [];
      // Flexible match: "FlowPOS Setup 1.1.0.exe", "FlowPOS-Setup.exe", or just "FlowPOS.exe"
      const installer = assets.find((a) =>
        /^flowpos[- ]setup[- ].*\.exe$/i.test(a.name) ||
        /^flowpos.*\.exe$/i.test(a.name)
      );
      if (installer) {
        const signed = await resolveAsset(installer.id);
        if (signed) return signed;
      }
    }
  } catch (err) {
    console.warn('[download-app] Failed to resolve latest release:', err);
  }

  // 2. Fallback: pinned v1.0.0 asset
  return resolveAsset(ASSET_ID);
}

async function handleDownload(request: NextRequest, isHead = false) {
  const clientIp = getClientIp(request);
  const rl = checkRateLimit(`download_flowpos:${clientIp}`, 25, 60);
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

  // Verify maintenance password if configured
  if (envPass && (!token || !safeCompare(token.trim(), envPass.trim()))) {
    return new NextResponse('Unauthorized: Maintenance password is required to download FlowPOS.exe', {
      status: 401,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  const downloadFileName = 'FlowPOS.exe';

  // 1. Preferred for Cloud/Vercel: Fetch pre-signed high-speed CDN URL from GitHub Releases
  // This avoids Vercel Lambda timeout (10s/60s) for large (100MB+) binary streaming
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

  // 2. Check for single local heavy binary in source root or downloads (for local/VPS run)
  const localFilePath = findLocalExecutable();
  if (localFilePath && fs.existsSync(/*turbopackIgnore: true*/ localFilePath)) {
    return serveLocalFile(localFilePath, downloadFileName, isHead);
  }

  // 3. Check for multi-part bundle files in public/downloads/ (Legacy fallback)
  const multiParts = findMultiPartFiles();
  if (multiParts) {
    return serveMultiPartFiles(multiParts, downloadFileName, isHead);
  }

  // 4. Fallback to bundled native launcher
  const lightweightPath = path.join(process.cwd(), 'public', 'downloads', 'pos-client.exe');
  if (fs.existsSync(/*turbopackIgnore: true*/ lightweightPath)) {
    return serveLocalFile(lightweightPath, downloadFileName, isHead);
  }

  return new NextResponse('FlowPOS.exe desktop executable not found. Please contact administrator.', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
}

function serveMultiPartFiles(partPaths: string[], downloadFileName: string, isHead: boolean) {
  try {
    let totalSize = 0;
    for (const p of partPaths) {
      totalSize += fs.statSync(p).size;
    }

    const headers = new Headers({
      'Content-Type': 'application/vnd.microsoft.portable-executable',
      'Content-Disposition': `attachment; filename="${downloadFileName}"; filename*=UTF-8''${encodeURIComponent(downloadFileName)}`,
      'Content-Length': totalSize.toString(),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store, no-cache, must-revalidate',
    });

    if (isHead) {
      return new NextResponse(null, { status: 200, headers });
    }

    // Robust multi-part streaming using PassThrough and Readable.toWeb
    const pass = new PassThrough();
    let currentPart = 0;

    const streamNext = () => {
      if (currentPart >= partPaths.length) {
        pass.end();
        return;
      }
      const partStream = fs.createReadStream(partPaths[currentPart++]);
      partStream.pipe(pass, { end: false });
      partStream.on('end', streamNext);
      partStream.on('error', (err) => {
        console.error(`[download-app] Error streaming part ${currentPart}:`, err);
        pass.emit('error', err);
      });
    };

    streamNext();

    return new NextResponse(Readable.toWeb(pass) as any, {
      status: 200,
      headers,
    });
  } catch (error: any) {
    console.error('[download-app] Error serving multi-part files:', error);
    return new NextResponse('Internal server error while streaming FlowPOS desktop app', {
      status: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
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
