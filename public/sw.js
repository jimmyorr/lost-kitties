const CACHE_PREFIX = 'lost-kitties-';
const CACHE_NAME = `${CACHE_PREFIX}v1`;

const SCOPE_URL = new URL('./', self.location.href);
const INDEX_URL = new URL('./index.html', SCOPE_URL).href;

const STATIC_PRECACHE_URLS = [
  SCOPE_URL.href,
  INDEX_URL,
  new URL('./manifest.webmanifest', SCOPE_URL).href,
  new URL('./apple-touch-icon.png', SCOPE_URL).href,
  new URL('./icon-192.png', SCOPE_URL).href,
  new URL('./icon-512.png', SCOPE_URL).href,
  new URL('./favicon.svg', SCOPE_URL).href,
];

function extractAssetUrls(html) {
  const urls = new Set();
  const pattern = /(?:src|href)=["']([^"']*assets\/[^"']+)["']/gi;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    try {
      const resolved = new URL(match[1], SCOPE_URL);
      if (resolved.origin === self.location.origin) {
        urls.add(resolved.href);
      }
    } catch {
      /* ignore malformed URLs */
    }
  }
  return Array.from(urls);
}

async function precacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  await cache.addAll(STATIC_PRECACHE_URLS);
  const indexResponse = await cache.match(INDEX_URL, { ignoreVary: true });
  if (indexResponse) {
    const html = await indexResponse.text();
    const assetUrls = extractAssetUrls(html);
    if (assetUrls.length > 0) {
      await cache.addAll(assetUrls);
    }
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(precacheAppShell().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function networkFirstNavigation(request) {
  const cache = await caches.open(CACHE_NAME);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      cache.put(INDEX_URL, response.clone());
    }
    return response;
  } catch {
    const cached =
      (await cache.match(request, { ignoreVary: true })) ||
      (await cache.match(INDEX_URL, { ignoreVary: true }));
    if (cached) return cached;
    throw new Error('Offline and not cached');
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') {
    cache.put(request, response.clone());
  }
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreVary: true });
  const networkPromise = fetch(request)
    .then((response) => {
      if (response && response.ok && response.type === 'basic') {
        cache.put(request, response.clone());
      }
      return response;
    })
    .catch(() => null);

  if (cached) return cached;
  const networkResponse = await networkPromise;
  if (networkResponse) return networkResponse;
  throw new Error('Offline and not cached');
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (url.pathname.includes('/assets/')) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});
