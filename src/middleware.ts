import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { parseSessionToken } from '@/lib/session';

const STAFF_ALLOWED_ADMIN_PREFIXES = [
  '/admin/pos',
  '/admin/orders',
  '/admin/floor',
  '/admin/qrs',
  '/admin/table-qrs',
  '/admin/login',
];

const ADMIN_ONLY_API_PREFIXES = [
  '/api/admin/manual-backup',
  '/api/admin/reports',
  '/api/admin/table-qr-tokens',
];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Protect /admin routes except /admin/login and static assets
  if (pathname.startsWith('/admin') && !pathname.startsWith('/admin/login')) {
    const authCookie = request.cookies.get('admin_session');
    const session = await parseSessionToken(authCookie?.value);

    if (!session.valid) {
      const loginUrl = new URL('/admin/login', request.url);
      loginUrl.searchParams.set('from', pathname);
      loginUrl.searchParams.set('reason', authCookie ? 'expired' : 'required');
      const res = NextResponse.redirect(loginUrl);
      res.cookies.set('admin_session', '', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production' && !process.env.FLOWPOS_DESKTOP,
        sameSite: 'lax',
        maxAge: 0,
        expires: new Date(0),
        path: '/',
      });
      return res;
    }

    if (session.role === 'staff') {
      const allowedForStaff = STAFF_ALLOWED_ADMIN_PREFIXES.some((prefix) => pathname.startsWith(prefix));
      if (!allowedForStaff) {
        return NextResponse.redirect(new URL('/admin/pos?denied=admin_only', request.url));
      }
    }
  }

  // Protect /api/admin routes (except maintenance password endpoints and logout)
  if (
    pathname.startsWith('/api/admin') &&
    !pathname.startsWith('/api/admin/download-pos-bat') &&
    !pathname.startsWith('/api/admin/download-pos-app') &&
    !pathname.startsWith('/api/admin/sync-redis-to-mongo') &&
    !pathname.startsWith('/api/admin/logout')
  ) {
    const authCookie = request.cookies.get('admin_session');
    const session = await parseSessionToken(authCookie?.value);

    if (!session.valid) {
      return NextResponse.json(
        { error: 'Unauthorized: Admin authentication required' },
        { status: 401 }
      );
    }

    if (session.role === 'staff' && ADMIN_ONLY_API_PREFIXES.some((p) => pathname.startsWith(p))) {
      return NextResponse.json(
        { error: 'Forbidden: Administrator role required' },
        { status: 403 }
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
