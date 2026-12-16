// Service worker aplikasi kasir.
// - Dokumen HTML, manifest, dan config.js: network-first (pembaruan langsung terlihat).
// - Aset lokal (logo, ikon): cache-first.
// - Library CDN: cache-first (versi sudah dikunci di URL).
// - API Supabase: tidak di-cache.
// Naikkan CACHE_VERSION setiap kali file aplikasi diperbarui.

const CACHE_VERSION = 'pos-app-1-0-1';
const CACHE_NAME = `${CACHE_VERSION}-static`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;

const STATIC_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './config.js',
  './logo.png',
  './icon-192.png',
  './icon-512.png',
  './icon-192-maskable.png',
  './icon-512-maskable.png',
  './apple-touch-icon.png',
  './favicon-32.png'
];

const CDN_PATTERNS = [
  /cdnjs\.cloudflare\.com/,
  /cdn\.jsdelivr\.net/,
  /unpkg\.com/,
  /fonts\.googleapis\.com/,
  /fonts\.gstatic\.com/
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(STATIC_ASSETS.map(url => cache.add(url).catch(err => console.warn('[SW] Gagal cache:', url, err))))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(names.filter(n => n !== 'pos-tour-state' && !n.startsWith(CACHE_VERSION)).map(n => caches.delete(n)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET') return;

  if (url.hostname.endsWith('supabase.co') ||
      url.hostname.endsWith('supabase.in') ||
      url.pathname.startsWith('/rest/v1') ||
      url.pathname.startsWith('/auth/v1') ||
      url.pathname.startsWith('/realtime/v1') ||
      url.pathname.startsWith('/storage/v1') ||
      url.pathname.startsWith('/functions/v1')) {
    return;
  }

  if (req.destination === 'image' && url.hostname !== location.hostname) {
    event.respondWith(networkFirst(req));
    return;
  }

  if (CDN_PATTERNS.some(p => p.test(url.href))) {
    event.respondWith(cacheFirst(req));
    return;
  }

  if (url.origin === location.origin) {
    if (req.destination === 'document' || url.pathname.endsWith('manifest.json') || url.pathname.endsWith('config.js') ||
        url.pathname.endsWith('/index.html') || url.pathname === '/') {
      event.respondWith(networkFirst(req));
      return;
    }
    event.respondWith(cacheFirst(req));
  }
});

async function cacheFirst(req) {
  const cached = await caches.match(req);
  if (cached) {
    fetch(req).then(fresh => {
      if (fresh && fresh.ok) {
        const copy = fresh.clone();
        caches.open(RUNTIME_CACHE).then(c => c.put(req, copy));
      }
    }).catch(() => {});
    return cached;
  }
  try {
    const fresh = await fetch(req);
    if (fresh && fresh.ok) {
      const cache = await caches.open(RUNTIME_CACHE);
      cache.put(req, fresh.clone());
    }
    return fresh;
  } catch (err) {
    if (req.destination === 'document') {
      const fallback = await caches.match('./index.html');
      if (fallback) return fallback;
    }
    throw err;
  }
}

async function networkFirst(req, timeoutMs = 3500) {
  const networkPromise = fetch(req).then(async fresh => {
    if (fresh && fresh.ok) {
      const cache = await caches.open(RUNTIME_CACHE);
      await cache.put(req, fresh.clone());
    }
    return fresh;
  });
  let timer;
  try {
    return await Promise.race([
      networkPromise,
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('network timeout')), timeoutMs); })
    ]);
  } catch (err) {
    const cached = await caches.match(req);
    if (cached) return cached;
    return networkPromise;
  } finally {
    clearTimeout(timer);
  }
}

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
  if (event.data === 'CLEAR_CACHE') {
    caches.keys().then(names => Promise.all(names.map(n => caches.delete(n))))
      .then(() => event.source.postMessage('CACHE_CLEARED'));
  }
});
