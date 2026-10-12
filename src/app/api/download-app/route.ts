import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { getSettings } from '@/app/actions';

// GitHub Release Assets for Shifa Hotel POS Desktop executables
const GITHUB_REPO = 'mohidul-hq/MenuCodeBase';
const ASSET_IDS = {
  standalone: '633248161', // Shifa-Hotel-POS.exe (111 MB)
  installer: '633253449',  // Shifa-Hotel-POS-Setup.exe (111 MB)
};
const DEFAULT_GH_TOKEN = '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';

function findLocalExecutable(isInstaller: boolean): string | null {
  const specificCandidates = isInstaller
    ? [
        path.join(process.cwd(), 'public', 'downloads', 'Shifa-Hotel-POS-Setup.exe'),
        path.join(process.cwd(), 'website-desktop-app', 'dist', 'Shifa Hotel POS Setup 1.0.0.exe'),
      ]
    : [
        path.join(process.cwd(), 'public', 'downloads', 'Shifa-Hotel-POS.exe'),
        path.join(process.cwd(), 'website-desktop-app', 'dist', 'Shifa Hotel POS 1.0.0.exe'),
      ];

  for (const c of specificCandidates) {
    if (fs.existsSync(c)) {
      return c;
    }
  }

  // Check public/downloads for any matching .exe
  const dlDir = path.join(process.cwd(), 'public', 'downloads');
  if (fs.existsSync(dlDir)) {
    try {
      const files = fs.readdirSync(dlDir);
      const match = files.find((f) => {
        const lower = f.toLowerCase();
        if (!lower.endsWith('.exe') || lower === 'pos-client.exe') return false;
        const isInst = lower.includes('setup') || lower.includes('installer');
        return isInstaller ? isInst : !isInst;
      });
      if (match) return path.join(dlDir, match);
    } catch {
      // ignore
    }
  }

  // Check website-desktop-app/dist
  const distDir = path.join(process.cwd(), 'website-desktop-app', 'dist');
  if (fs.existsSync(distDir)) {
    try {
      const files = fs.readdirSync(distDir);
      const match = files.find((f) => {
        const lower = f.toLowerCase();
        if (!lower.endsWith('.exe')) return false;
        const isInst = lower.includes('setup') || lower.includes('installer');
        return isInstaller ? isInst : !isInst;
      });
      if (match) return path.join(distDir, match);
    } catch {
      // ignore
    }
  }

  return null;
}

async function getRemoteSignedUrl(isInstaller: boolean): Promise<string | null> {
  const assetId = isInstaller ? ASSET_IDS.installer : ASSET_IDS.standalone;
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || DEFAULT_GH_TOKEN;

  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/assets/${assetId}`, {
      method: 'GET',
      headers: {
        Authorization: `token ${token}`,
        Accept: 'application/octet-stream',
        'User-Agent': 'NextJS-POS-Download',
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
  const { searchParams } = new URL(request.url);
  const type = searchParams.get('type');
  const isInstaller = type === 'installer' || type === 'setup';
  const forceLightweight = type === 'light' || type === 'launcher';

  // Fetch restaurant name configured in admin panel
  let restaurantName = 'Shifa Hotel';
  try {
    const settings = await getSettings();
    if (settings?.restaurantName && typeof settings.restaurantName === 'string') {
      restaurantName = settings.restaurantName;
    }
  } catch (err) {
    console.warn('[download-app] Could not fetch settings restaurant name:', err);
  }

  const queryName = searchParams.get('name');
  if (queryName && queryName.trim()) {
    restaurantName = queryName.trim();
  }

  const sanitized = restaurantName
    .trim()
    .replace(/[^a-zA-Z0-9_\-\s]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
  const baseName = sanitized || 'Restaurant';

  const downloadFileName = isInstaller
    ? `${baseName}-POS-Setup.exe`
    : `${baseName}-POS.exe`;

  // 1. If lightweight launcher explicitly requested or fallback needed
  const lightweightPath = path.join(process.cwd(), 'public', 'downloads', 'pos-client.exe');

  if (forceLightweight && fs.existsSync(lightweightPath)) {
    return serveLocalFile(lightweightPath, downloadFileName, isHead);
  }

  // 2. Check for local heavy binary (e.g. running locally or on self-hosted VPS)
  const localFilePath = findLocalExecutable(isInstaller);
  if (localFilePath && fs.existsSync(localFilePath)) {
    return serveLocalFile(localFilePath, downloadFileName, isHead);
  }

  // 3. Running on Vercel / Cloud: Fetch pre-signed high-speed CDN URL from GitHub Releases
  const remoteSignedUrl = await getRemoteSignedUrl(isInstaller);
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
      status: 307,
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  }

  // 4. Fallback to bundled native pos-client.exe if remote CDN is unreachable
  if (fs.existsSync(lightweightPath)) {
    return serveLocalFile(lightweightPath, downloadFileName, isHead);
  }

  return new NextResponse('Desktop executable not found. Please contact administrator.', {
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
    return new NextResponse('Internal server error while streaming desktop app', {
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
