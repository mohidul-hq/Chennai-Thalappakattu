'use client';

import { useEffect, useRef } from 'react';
import { checkSessionStatus } from '@/app/actions';
import { quickLogout, isSessionExpired, getSessionRemainingMs, recordSessionLogin } from '@/lib/authClient';

/**
 * Global Admin & Cashier 8-Hour Shift Session Guard
 * Runs continuously in AdminLayout to:
 * 1. Enforce strict 8-hour automatic session expiration and auto-logout
 * 2. Periodically verify session validity with the server
 * 3. Immediately trigger quickLogout('expired') when expiration threshold is reached
 */
export default function AdminSessionGuard() {
  const lastServerCheckRef = useRef<number>(0);
  const hasWarnedRef = useRef<boolean>(false);

  useEffect(() => {
    lastServerCheckRef.current = Date.now();
    // 1. Initial health-check: ensure session timestamp exists
    if (!localStorage.getItem('flowpos_session_expires_at')) {
      checkSessionStatus().then((status) => {
        if (!status.valid) {
          quickLogout('expired');
        } else if (status.remainingMs !== undefined) {
          recordSessionLogin(Date.now() + status.remainingMs);
        }
      }).catch(() => {});
    }

    // 2. High-frequency client timer (every 15s) to guarantee instantaneous logout upon 8-hour expiry
    const timer = setInterval(() => {
      // Check client expiration timestamp
      if (isSessionExpired()) {
        quickLogout('expired');
        return;
      }

      // Check 5-minute warning threshold
      const remainingMs = getSessionRemainingMs();
      if (remainingMs > 0 && remainingMs <= 5 * 60 * 1000 && !hasWarnedRef.current) {
        hasWarnedRef.current = true;
        console.warn('FlowPOS: Admin session will expire in less than 5 minutes.');
      }

      // Every 3 minutes, verify with server in the background
      const now = Date.now();
      if (now - lastServerCheckRef.current >= 3 * 60 * 1000) {
        lastServerCheckRef.current = now;
        checkSessionStatus()
          .then((status) => {
            if (!status.valid) {
              quickLogout('expired');
            } else if (status.remainingMs !== undefined) {
              recordSessionLogin(Date.now() + status.remainingMs);
            }
          })
          .catch(() => {});
      }
    }, 15000);

    // 3. Check immediately when cashier/admin switches back to the browser tab
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') {
        if (isSessionExpired()) {
          quickLogout('expired');
          return;
        }

        // If tab was dormant for > 60s, do a server verification
        const now = Date.now();
        if (now - lastServerCheckRef.current >= 60 * 1000) {
          lastServerCheckRef.current = now;
          checkSessionStatus()
            .then((status) => {
              if (!status.valid) {
                quickLogout('expired');
              } else if (status.remainingMs !== undefined) {
                recordSessionLogin(Date.now() + status.remainingMs);
              }
            })
            .catch(() => {});
        }
      }
    };

    window.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);

    return () => {
      clearInterval(timer);
      window.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
    };
  }, []);

  return null;
}
