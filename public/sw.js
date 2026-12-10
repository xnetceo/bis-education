/* Blue Education — Production Service Worker
 * Rules:
 *  - NEVER intercept or cache /api/*, WebSockets, or non-GET requests (POST/PATCH/DELETE).
 *  - Navigations: Network-first with cached shell / clean Uzbek offline fallback.
 *  - Hashed Vite assets (/assets/*) & brand assets: Stale-while-revalidate.
 *  - Automatically purges stale cache versions on activate.
 */

const CACHE_VERSION = 'blue-pwa-v1';
const SHELL_ASSETS = ['/blue-logo.svg', '/manifest.webmanifest'];

const OFFLINE_HTML = `<!DOCTYPE html>
<html lang="uz">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="#060A14">
  <title>Blue — Internet aloqasi yo'q</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #060A14;
      color: #F4F6FA;
      font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      padding: 24px;
    }
    .card {
      width: 100%;
      max-width: 400px;
      background: #101522;
      border: 1px solid #22293A;
      border-radius: 14px;
      padding: 28px 24px;
      text-align: center;
    }
    h1 { font-size: 20px; font-weight: 600; margin-bottom: 10px; color: #F7F8F8; }
    p { font-size: 14px; line-height: 1.55; color: #9BA3B4; margin-bottom: 22px; }
    button {
      background: #5E6AD2;
      color: #FFFFFF;
      border: 0;
      border-radius: 8px;
      padding: 10px 18px;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
    }
    button:hover { background: #6E7BE0; }
  </style>
</head>
<body>
  <main class="card">
    <h1>Internet aloqasi uzilgan</h1>
    <p>Blue platformasiga ulanish uchun internetni tekshiring va sahifani qayta yuklang.</p>
    <button type="button" onclick="window.location.reload()">Qayta urinish</button>
  </main>
</body>
</html>`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) => cache.addAll(SHELL_ASSETS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  // Never touch non-GET mutations (POST, PATCH, PUT, DELETE)
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  // Only handle same-origin http(s) traffic
  if (url.origin !== self.location.origin) return;

  // Never intercept API calls, WebSockets, or Socket.IO endpoints
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname === '/api' ||
    url.pathname.startsWith('/socket.io/')
  ) {
    return;
  }

  // Navigation requests: Network-first with cached index / Uzbek offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put('/', copy)).catch(() => {});
          }
          return response;
        })
        .catch(async () => {
          const cachedShell = await caches.match('/');
          if (cachedShell) return cachedShell;
          return new Response(OFFLINE_HTML, {
            status: 503,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        })
    );
    return;
  }

  // Static Vite hashed assets & brand files: Stale-while-revalidate
  const isStaticAsset =
    url.pathname.startsWith('/assets/') ||
    url.pathname === '/blue-logo.svg' ||
    url.pathname === '/manifest.webmanifest';

  if (isStaticAsset) {
    event.respondWith(
      caches.open(CACHE_VERSION).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok && response.type === 'basic') {
              cache.put(request, response.clone()).catch(() => {});
            }
            return response;
          })
          .catch(() => null);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const fresh = await networkPromise;
        return fresh || new Response('', { status: 504 });
      })
    );
  }
});
