import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { getSettings } from '@/app/actions';

function findExecutable(isInstaller: boolean): string | null {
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

  // Fallback 1: Scan public/downloads for any matching .exe
  const dlDir = path.join(process.cwd(), 'public', 'downloads');
  if (fs.existsSync(dlDir)) {
    try {
      const files = fs.readdirSync(dlDir);
      const match = files.find((f) => {
        const lower = f.toLowerCase();
        if (!lower.endsWith('.exe')) return false;
        const isInst = lower.includes('setup') || lower.includes('installer');
        return isInstaller ? isInst : !isInst;
      });
      if (match) return path.join(dlDir, match);
    } catch {
      // ignore
    }
  }

  // Fallback 2: Scan website-desktop-app/dist for any matching .exe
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

async function handleDownload(request: NextRequest, isHead = false) {
  const { searchParams } = new URL(request.url);
  const type = searchParams.get('type');
  const isInstaller = type === 'installer' || type === 'setup';

  // Fetch configured restaurant name from admin settings
  let restaurantName = 'Shifa Hotel';
  try {
    const settings = await getSettings();
    if (settings?.restaurantName && typeof settings.restaurantName === 'string') {
      restaurantName = settings.restaurantName;
    }
  } catch (err) {
    console.warn('Could not read settings for app download name, using default:', err);
  }

  // Also allow URL override if provided
  const queryName = searchParams.get('name');
  if (queryName && queryName.trim()) {
    restaurantName = queryName.trim();
  }

  // Clean the restaurant name for a safe, professional filename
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

  const filePath = findExecutable(isInstaller);

  if (!filePath || !fs.existsSync(filePath)) {
    console.error(`[download-app] No desktop executable found on server. Looked for isInstaller=${isInstaller}`);
    return new NextResponse(
      'Desktop executable not found. Please contact administrator or build the desktop app.',
      {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      }
    );
  }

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
    console.error('Error serving desktop app download:', error);
    return new NextResponse('Internal server error while serving desktop app', {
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
