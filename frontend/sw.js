const CACHE_NAME = 'tek-tahta-v6';

const STATIC_ASSETS = [
  './',
  './index.html',
  './ogrenci.html',
  './sinif-ozeti.html',
  './style.css',
  './api.js',
  './packet.js',
  './nearby.js',
  './results.js',
  './inbox.js',
  './fractions.js',
  './practice.js',
  './speech.js',
  './app.js',
  './ogrenci.js',
  './sinif-ozeti.js'
];

const STATIC_PATHS = new Set(
  STATIC_ASSETS.map(asset => new URL(asset, self.location.href).pathname)
);

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(
        STATIC_ASSETS.map(asset => new Request(asset, { cache: 'reload' }))
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(key => key.startsWith('tek-tahta-') && key !== CACHE_NAME)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);

  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    /(^|\/)api(\/|$)/.test(url.pathname)
  ) {
    return;
  }

  event.respondWith(networkFirst(request, url));
});

async function networkFirst(request, url) {
  const isStatic = STATIC_PATHS.has(url.pathname);
  const cacheKey = isStatic ? url.origin + url.pathname : request;

  let response;

  try {
    response = await fetch(request);
  } catch (error) {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(cacheKey);

    if (cached) {
      return cached;
    }

    throw error;
  }

  if (
    isStatic &&
    response.status === 200 &&
    response.type === 'basic' &&
    !response.redirected &&
    !url.search &&
    !/\bno-store\b/i.test(response.headers.get('Cache-Control') || '')
  ) {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(cacheKey, response.clone());
    } catch {
      // Önbellek hatası ağ yanıtını engellememeli.
    }
  }

  return response;
}
