import { NextRequest, NextResponse } from 'next/server';
import { executeDailyShiftResetCron } from '@/app/actions';
import { verifySessionToken } from '@/lib/session';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Secure Backend Cron Route for Daily Shift Reset:
 * Triggered automatically by Vercel Cron, external cron services, or an authorized admin.
 *
 * Security:
 * 1. Checks Authorization header: Bearer <CRON_SECRET>
 * 2. Checks x-cron-secret header
 * 3. Checks ?secret=<CRON_SECRET> query parameter
 * 4. Checks active verified admin session cookie
 * 5. In development without secrets configured, permits local loopback requests
 *
 * Actions:
 * - Computes and saves the Z-Report for the concluding day/shift.
 * - Archives completed/settled orders to permanent history.
 * - NEVER DELETES ANY ORDERS FROM THE DATABASE.
 * - Resets daily counters (e.g., takeaway token counter starts fresh for the new day).
 * - Revalidates all admin and POS cache paths.
 */
async function handleReset(req: NextRequest) {
  try {
    const cronSecret = process.env.CRON_SECRET;
    const adminPassword = process.env.ADMIN_PASSWORD;

    const authHeader = req.headers.get('authorization');
    const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7).trim() : null;
    const xCronSecret = req.headers.get('x-cron-secret')?.trim();
    const querySecret = (
      req.nextUrl.searchParams.get('secret') ||
      req.nextUrl.searchParams.get('key') ||
      req.nextUrl.searchParams.get('token')
    )?.trim();

    const providedSecret = bearerToken || xCronSecret || querySecret;

    // Check admin session cookie for manual trigger from dashboard
    const adminSessionCookie = req.cookies.get('admin_session')?.value;
    const isAdmin = await verifySessionToken(adminSessionCookie);
    if (isAdmin) {
      const origin = req.headers.get('origin');
      if (origin) {
        try {
          const originUrl = new URL(origin);
          const host = req.headers.get('host');
          if (!host || originUrl.host !== host) {
            return NextResponse.json({ success: false, error: 'CSRF origin validation failed' }, { status: 403 });
          }
        } catch {
          return NextResponse.json({ success: false, error: 'Invalid Origin header' }, { status: 403 });
        }
      }
    }

    const isSecretValid = Boolean(
      (cronSecret && providedSecret === cronSecret) ||
      (adminPassword && providedSecret === adminPassword)
    );

    if (!isSecretValid && !isAdmin) {
      return NextResponse.json(
        {
          success: false,
          error: 'Unauthorized: Invalid or missing cron secret. Please provide Authorization: Bearer <CRON_SECRET>.',
        },
        { status: 401 }
      );
    }

    const targetDateKey = req.nextUrl.searchParams.get('targetDate')?.trim() || undefined;
    const force = req.nextUrl.searchParams.get('force') === 'true';

    const result = await executeDailyShiftResetCron({
      targetDateKey,
      force,
      authorizationProof: isAdmin ? adminSessionCookie : providedSecret,
    });

    return NextResponse.json(result, {
      status: 200,
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    });
  } catch (err: any) {
    console.error('[Cron Daily Reset] Error executing reset:', err);
    return NextResponse.json(
      {
        success: false,
        error: err?.message || 'Failed to execute daily shift reset',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleReset(req);
}

