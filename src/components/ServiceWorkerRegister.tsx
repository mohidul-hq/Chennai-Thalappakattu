'use client';

import { useEffect } from 'react';

export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('/sw.js', { scope: '/' })
        .then((reg) => {
          // Immediately try to update if online
          if (navigator.onLine) {
            reg.update().catch(() => {});
          }
        })
        .catch((err) => {
          console.warn('Early Service Worker registration error:', err);
        });
    }
  }, []);

  return null;
}
