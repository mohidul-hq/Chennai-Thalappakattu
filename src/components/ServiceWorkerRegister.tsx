'use client';

import { useEffect } from 'react';

export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }

    navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .then((reg) => {
        // If a new service worker is found and installed, activate it
        if (reg.waiting) {
          reg.waiting.postMessage({ action: 'SKIP_WAITING' });
        }

        reg.addEventListener('updatefound', () => {
          const installingWorker = reg.installing;
          if (installingWorker) {
            installingWorker.addEventListener('statechange', () => {
              if (installingWorker.state === 'installed' && navigator.serviceWorker.controller) {
                console.log('[FlowPOS] New version installed and ready for offline use.');
              }
            });
          }
        });

        // Background update check if online
        if (navigator.onLine) {
          reg.update().catch(() => {});
        }

        // Periodic background update check every 30 minutes
        const updateInterval = setInterval(() => {
          if (navigator.onLine) {
            reg.update().catch(() => {});
          }
        }, 30 * 60 * 1000);

        // Also check on network reconnect
        const handleOnline = () => {
          reg.update().catch(() => {});
        };
        window.addEventListener('online', handleOnline);

        return () => {
          clearInterval(updateInterval);
          window.removeEventListener('online', handleOnline);
        };
      })
      .catch((err) => {
        console.warn('[FlowPOS] Service Worker registration failed:', err);
      });
  }, []);

  return null;
}
