import { NextRequest, NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const type = searchParams.get('type');

  const isInstaller = type === 'installer' || type === 'setup';
  const fileName = isInstaller ? 'Shifa-Hotel-POS-Setup.exe' : 'Shifa-Hotel-POS.exe';

  // Candidate paths
  const candidatePaths = [
    path.join(process.cwd(), 'public', 'downloads', fileName),
    path.join(process.cwd(), fileName),
    path.join(process.cwd(), 'website-desktop-app', 'dist', isInstaller ? 'Shifa Hotel POS Setup 1.0.0.exe' : 'Shifa Hotel POS 1.0.0.exe'),
  ];

  let filePath = '';
  for (const p of candidatePaths) {
    if (fs.existsSync(p)) {
      filePath = p;
      break;
    }
  }

  if (!filePath) {
    return new NextResponse('Desktop executable not found. Please build or contact administrator.', {
      status: 404,
      headers: { 'Content-Type': 'text/plain' },
    });
  }

  try {
    const fileStat = fs.statSync(filePath);
    const fileStream = fs.createReadStream(filePath);

    // Convert Node readable stream to Web ReadableStream
    const readable = new ReadableStream({
      start(controller) {
        fileStream.on('data', (chunk) => controller.enqueue(chunk));
        fileStream.on('end', () => controller.close());
        fileStream.on('error', (err) => controller.error(err));
      },
    });

    return new NextResponse(readable, {
      headers: {
        'Content-Type': 'application/vnd.microsoft.portable-executable',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Content-Length': fileStat.size.toString(),
      },
    });
  } catch (error: any) {
    console.error('Error serving download:', error);
    return new NextResponse('Internal server error while streaming file', { status: 500 });
  }
}
