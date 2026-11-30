/* BOT INVASION service worker — network-first for the game page, nothing else cached.
   Never intercepts the live multiplayer socket (/ws), analytics (/a), admin or health endpoints. */
const VERSION = '__BUILD__';
const CACHE = `bot-invasion-${VERSION}`;
const SHELL = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => undefined));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('bot-invasion-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (e) => {
  if (e.data === 'skipWaiting') self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (!['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png', '/icon-maskable-512.png', '/apple-touch-icon.png', '/favicon.png', '/privacy.html', '/terms.html'].includes(url.pathname)) return;
  // Network first: players always get the client matching the live server; the cache is only an offline fallback.
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(url.pathname === '/index.html' ? '/' : req, copy)).catch(() => undefined);
        }
        return res;
      })
      .catch(() => caches.match(url.pathname === '/index.html' ? '/' : req).then((r) => r || Response.error())),
  );
});
