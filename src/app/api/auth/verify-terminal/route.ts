import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Verifies terminal admin credentials against server env (for first-time Electron SQLite provisioning).
 * Rate-limited and constant-time compared; never returns secrets or sets cloud cookies.
 */
export async function POST(req: NextRequest) {
  const clientIp = getClientIp(req);
  const rl = checkRateLimit(`verify_terminal:${clientIp}`, 10, 300);
  if (!rl.success) {
    return NextResponse.json(
      { ok: false, error: `Too many attempts. Try again in ${rl.resetSeconds}s.` },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const cleanUser = String(body?.username || '').trim().toLowerCase();
  const cleanPass = String(body?.password || '').trim();

  if (!cleanUser || !cleanPass) {
    return NextResponse.json({ ok: false, error: 'Username and password required' }, { status: 400 });
  }

  const envUser = String(process.env.ADMIN_USER || '').trim().toLowerCase();
  const envPass = String(process.env.ADMIN_PASS || '').trim();
  if (!envUser || !envPass) {
    return NextResponse.json({ ok: false, error: 'Server credentials unconfigured' }, { status: 503 });
  }

  const uA = Buffer.from(cleanUser);
  const uB = Buffer.from(envUser);
  const pA = Buffer.from(cleanPass);
  const pB = Buffer.from(envPass);

  const userOk = uA.length === uB.length && crypto.timingSafeEqual(uA, uB);
  const passOk = pA.length === pB.length && crypto.timingSafeEqual(pA, pB);

  if (!userOk || !passOk) {
    return NextResponse.json({ ok: false, error: 'Invalid credentials' }, { status: 401 });
  }

  return NextResponse.json({ ok: true, role: 'admin' });
}
