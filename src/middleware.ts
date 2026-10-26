import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { verifySessionToken } from '@/lib/session';

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Protect /admin routes except /admin/login and static assets
  if (pathname.startsWith('/admin') && !pathname.startsWith('/admin/login')) {
    const authCookie = request.cookies.get('admin_session');
    const isValid = await verifySessionToken(authCookie?.value);

    if (!isValid) {
      const loginUrl = new URL('/admin/login', request.url);
      loginUrl.searchParams.set('from', pathname);
      const res = NextResponse.redirect(loginUrl);
      if (authCookie) {
        res.cookies.delete('admin_session');
      }
      return res;
    }
  }

  // Protect /api/admin routes (except maintenance password endpoints)
  if (
    pathname.startsWith('/api/admin') &&
    !pathname.startsWith('/api/admin/download-pos-bat') &&
    !pathname.startsWith('/api/admin/download-pos-app') &&
    !pathname.startsWith('/api/admin/sync-redis-to-mongo')
  ) {
    const authCookie = request.cookies.get('admin_session');
    const isValid = await verifySessionToken(authCookie?.value);

    if (!isValid) {
      return NextResponse.json(
        { error: 'Unauthorized: Admin authentication required' },
        { status: 401 }
      );
    }
  }

  const response = NextResponse.next();

  // Add security headers
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'SAMEORIGIN');
  response.headers.set('X-XSS-Protection', '1; mode=block');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)'],
};
