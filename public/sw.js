const CACHE_PREFIX = 'lost-kitties-';
const CACHE_NAME = `${CACHE_PREFIX}v2`;

const SCOPE_URL = new URL('./', self.location.href);
const INDEX_URL = new URL('./index.html', SCOPE_URL).href;

const STATIC_PRECACHE_URLS = [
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

async function syncAssetsFromHtml(cache, html) {
  const assetUrls = extractAssetUrls(html);
  if (assetUrls.length === 0) return;

  await Promise.all(
    assetUrls.map(async (url) => {
      const existing = await cache.match(url, { ignoreVary: true });
      if (existing) return;
      try {
        const res = await fetch(url);
        if (res && res.ok && res.type === 'basic') {
          await cache.put(url, res);
        }
      } catch {
        /* ignore offline asset prefetch errors */
      }
    })
  );

  // Prune superseded hashed /assets/* bundles from earlier deploys
  const activeSet = new Set(assetUrls);
  const cachedRequests = await cache.keys();
  await Promise.all(
    cachedRequests
      .filter((req) => {
        const u = new URL(req.url);
        return u.pathname.includes('/assets/') && !activeSet.has(u.href);
      })
      .map((req) => cache.delete(req))
  );
}

async function precacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  await Promise.all(
    STATIC_PRECACHE_URLS.map(async (url) => {
      const res = await fetch(url, { cache: 'no-cache' });
      if (res && res.ok && res.type === 'basic') {
        await cache.put(url, res);
      }
    })
  );

  const indexResponse = await fetch(INDEX_URL, { cache: 'no-cache' });
  if (indexResponse && indexResponse.ok && indexResponse.type === 'basic') {
    await cache.put(INDEX_URL, indexResponse.clone());
    await cache.put(SCOPE_URL.href, indexResponse.clone());
    const html = await indexResponse.text();
    await syncAssetsFromHtml(cache, html);
  }
}

const ART_BATCH_SIZE = 6;

/** Download theme art that is not cached yet, a few files at a time. */
async function cacheArt(urls) {
  const artRoot = new URL('./themes/', SCOPE_URL).href;
  const wanted = urls
    .map((url) => new URL(url, SCOPE_URL).href)
    .filter((href) => href.startsWith(artRoot));
  const cache = await caches.open(CACHE_NAME);

  for (let i = 0; i < wanted.length; i += ART_BATCH_SIZE) {
    await Promise.all(
      wanted.slice(i, i + ART_BATCH_SIZE).map(async (url) => {
        if (await cache.match(url, { ignoreVary: true })) return;
        try {
          const res = await fetch(url);
          if (res.ok && res.type === 'basic') await cache.put(url, res);
        } catch {
          /* offline: retried the next time the app opens */
        }
      })
    );
  }
}

// One at a time, so repeated requests find the art already cached.
let artQueue = Promise.resolve();

self.addEventListener('message', (event) => {
  if (event.data?.type === 'cache-art' && Array.isArray(event.data.urls)) {
    const { urls } = event.data;
    artQueue = artQueue.then(() => cacheArt(urls)).catch(() => {});
    event.waitUntil(artQueue);
  }
});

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
    // Use cache: 'no-cache' so GitHub Pages max-age=600 HTTP cache revalidates ETag immediately
    const response = await fetch(request.url, { cache: 'no-cache' });
    if (response && response.ok && response.type === 'basic') {
      const htmlClone = response.clone();
      await Promise.all([
        cache.put(INDEX_URL, response.clone()),
        cache.put(SCOPE_URL.href, response.clone()),
      ]);
      htmlClone
        .text()
        .then((html) => syncAssetsFromHtml(cache, html))
        .catch(() => {});
    }
    return response;
  } catch {
    const cached =
      (await cache.match(INDEX_URL, { ignoreVary: true })) ||
      (await cache.match(SCOPE_URL.href, { ignoreVary: true })) ||
      (await cache.match(request, { ignoreVary: true }));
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
  const networkPromise = fetch(request.url, { cache: 'no-cache' })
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
    if (url.pathname.includes('/gallery')) return;
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (url.pathname.includes('/assets/')) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});
