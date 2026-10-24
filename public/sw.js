const CACHE_NAME = 'flowpos-cache-v3';

// Core routes and assets required for 100% offline Admin & POS operation
const PRECACHE_URLS = [
  '/admin/pos',
  '/admin/login',
  '/admin/orders',
  '/admin',
  '/admin/menu-items',
  '/admin/categories',
  '/admin/settings',
  '/favicon.ico',
  '/icon.png',
  '/flowpos-logo.png',
  '/logo.png',
  '/manifest.json',
];

// Helper to identify Next.js App Router RSC (React Server Component) data requests
function isRscRequest(url, request) {
  return (
    url.searchParams.has('_rsc') ||
    request.headers.get('rsc') === '1' ||
    request.headers.get('accept')?.includes('text/x-component') ||
    request.headers.has('next-router-state-tree')
  );
}

// Helper to identify static assets (scripts, styles, fonts, images)
function isStaticAsset(url) {
  return (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/_next/image') ||
    url.pathname.match(/\.(png|jpg|jpeg|gif|svg|webp|avif|ico|css|js|woff|woff2|ttf|eot)$/i) ||
    url.hostname.includes('fonts.googleapis.com') ||
    url.hostname.includes('fonts.gstatic.com')
  );
}

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      // Pre-cache with resilient per-URL fetching so one failed asset doesn't break installation
      const promises = PRECACHE_URLS.map(async (url) => {
        try {
          const res = await fetch(url, { cache: 'no-cache', redirect: 'follow' });
          if (res && (res.status === 200 || res.type === 'opaque')) {
            await cache.put(url, res);
          }
        } catch (err) {
          console.warn('[FlowPOS SW] Precache skipped for:', url, err);
        }
      });
      await Promise.all(promises);
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => {
          console.log('[FlowPOS SW] Purging obsolete cache store:', key);
          return caches.delete(key);
        })
      );
    }).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Only handle GET requests
  if (event.request.method !== 'GET') {
    return;
  }

  // Never cache API mutations or Server Actions (handled by OfflineStorage / Sync Engine)
  if (url.pathname.startsWith('/api/') || event.request.headers.has('next-action')) {
    return;
  }

  // 1. Next.js RSC Data Navigation Requests (?_rsc=... or accept: text/x-component)
  // Ensures seamless client-side page switching between admin tabs when offline!
  if (isRscRequest(url, event.request)) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(async () => {
          // A. Exact match in cache
          const exact = await caches.match(event.request);
          if (exact) return exact;

          // B. Match ignoring search params (_rsc dynamic tokens)
          const matchedByPath = await caches.match(url.pathname, { ignoreSearch: true });
          if (matchedByPath) return matchedByPath;

          // C. If an admin page, fallback to cached POS or Orders
          if (url.pathname.startsWith('/admin')) {
            const posFallback = await caches.match('/admin/pos', { ignoreSearch: true });
            if (posFallback) return posFallback;
          }

          // Return an empty valid component stream instead of dropping connection
          return new Response('', {
            status: 200,
            headers: { 'Content-Type': 'text/x-component' },
          });
        })
    );
    return;
  }

  // 2. Full HTML Document Navigation (Reloads, direct link opens)
  if (event.request.mode === 'navigate' || event.request.headers.get('accept')?.includes('text/html')) {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(async () => {
          // A. Exact match
          const cached = await caches.match(event.request);
          if (cached) return cached;

          // B. Pathname match without query parameters
          const pathCached = await caches.match(url.pathname, { ignoreSearch: true });
          if (pathCached) return pathCached;

          // C. Route-specific admin fallback
          if (url.pathname.startsWith('/admin')) {
            const posCached = await caches.match('/admin/pos');
            if (posCached) return posCached;
            const loginCached = await caches.match('/admin/login');
            if (loginCached) return loginCached;
          }

          // D. General root fallback
          const rootCached = await caches.match('/');
          if (rootCached) return rootCached;

          return new Response(
            `<!DOCTYPE html>
            <html lang="en">
            <head>
              <meta charset="utf-8"/>
              <meta name="viewport" content="width=device-width, initial-scale=1"/>
              <title>FlowPOS - Offline Mode</title>
              <style>
                body { margin:0; padding:2rem; font-family:-apple-system,BlinkMacSystemFont,sans-serif; background:#0f172a; color:#f8fafc; display:flex; flex-direction:column; align-items:center; justify-content:center; min-height:100vh; text-align:center; }
                .card { background:#1e293b; border:1px solid #334155; padding:2rem; border-radius:1rem; max-width:440px; box-shadow:0 10px 25px rgba(0,0,0,0.5); }
                h1 { margin-top:0; color:#38bdf8; font-size:1.5rem; }
                p { color:#94a3b8; font-size:0.95rem; line-height:1.5; }
                a { display:inline-block; margin-top:1rem; padding:0.75rem 1.5rem; background:#2563eb; color:#fff; text-decoration:none; border-radius:0.5rem; font-weight:600; }
              </style>
            </head>
            <body>
              <div class="card">
                <h1>⚡ FlowPOS Offline</h1>
                <p>You are currently operating without an internet connection. Previously cached POS and Admin interfaces are safe and active.</p>
                <a href="/admin/pos">Go to POS Billing Terminal</a>
              </div>
            </body>
            </html>`,
            { headers: { 'Content-Type': 'text/html' } }
          );
        })
    );
    return;
  }

  // 3. Static Assets & Media (Cache-First with Background Stale-While-Revalidate)
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(event.request).then((cachedResponse) => {
        // Fetch in background to keep cache fresh
        const fetchPromise = fetch(event.request)
          .then((networkResponse) => {
            if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
              const clone = networkResponse.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
            }
            return networkResponse;
          })
          .catch(() => cachedResponse || new Response(null, { status: 504, statusText: 'Gateway Timeout' }));

        return cachedResponse || fetchPromise;
      })
    );
    return;
  }

  // 4. Default fetch behavior for other same-origin requests
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request).then((cached) => {
        return (
          cached ||
          fetch(event.request)
            .then((res) => {
              if (res && res.status === 200) {
                const clone = res.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
              }
              return res;
            })
            .catch(() => cached || new Response(null, { status: 504, statusText: 'Gateway Timeout' }))
        );
      })
    );
  }
});

// Communication channel for administrative control
self.addEventListener('message', (event) => {
  if (event.data && event.data.action === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
