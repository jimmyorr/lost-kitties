const CACHE_PREFIX = 'lost-kitties-';
const CACHE_NAME = `${CACHE_PREFIX}v2`;

const SCOPE_URL = new URL('./', self.location.href);
const INDEX_URL = new URL('./index.html', SCOPE_URL).href;

// How long a navigation waits for the network before it opens the saved version.
const NAVIGATION_WAIT_MS = 3000;
const ICONS_WAIT_MS = 5000;
const FILE_TIMEOUT_MS = 30_000;

const delay = (ms) => new Promise((done) => setTimeout(done, ms));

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

/** Fetch a file and cache it whole. Rejects on an error status, a cut-off body or a stall. */
async function fetchIntoCache(cache, url, init = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FILE_TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (!response.ok || response.type !== 'basic') throw new Error(`Could not load ${url}`);
    await cache.put(url, response);
  } finally {
    clearTimeout(timer);
  }
}

function sameAssetSet(a, b) {
  if (a.length !== b.length) return false;
  const set = new Set(a);
  return b.every((url) => set.has(url));
}

/**
 * Save a version of the app from its index.html response.
 * The saved page is replaced only once every script and style it needs is cached, so an
 * interrupted download leaves the previous version working.
 * Returns true when an existing cached version was replaced by a different asset set.
 */
async function saveVersion(cache, response) {
  if (!response.ok || response.type !== 'basic') throw new Error('Could not load the page');
  const html = await response.text();
  const assetUrls = extractAssetUrls(html);
  if (assetUrls.length === 0) throw new Error('Not an app page');

  await Promise.all(
    assetUrls.map(async (url) => {
      if (await cache.match(url, { ignoreVary: true })) return;
      await fetchIntoCache(cache, url);
    })
  );

  const previous = await cache.match(INDEX_URL, { ignoreVary: true });
  const previousAssets = previous ? extractAssetUrls(await previous.text()) : [];
  const changed = Boolean(previous && !sameAssetSet(assetUrls, previousAssets));
  // Not the original headers: they can describe a compressed body, and this one is plain text.
  const headers = { 'content-type': 'text/html; charset=utf-8' };
  await cache.put(INDEX_URL, new Response(html, { headers }));

  // Prune older /assets/* bundles. The previous version may still be loading in a tab.
  const keep = new Set([...assetUrls, ...previousAssets]);
  const cachedRequests = await cache.keys();
  await Promise.all(
    cachedRequests
      .filter(({ url }) => new URL(url).pathname.includes('/assets/') && !keep.has(url))
      .map((request) => cache.delete(request))
  );

  return changed;
}

async function notifyUpdateReady() {
  const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: false });
  for (const client of clients) {
    client.postMessage({ type: 'update-ready' });
  }
}

let pendingUpdateCheck = null;

/** Check the network for a newer app shell, cache it atomically, and notify open tabs. */
function checkForUpdate() {
  if (pendingUpdateCheck) return pendingUpdateCheck;
  pendingUpdateCheck = (async () => {
    try {
      const cache = await caches.open(CACHE_NAME);
      const response = await fetch(INDEX_URL, { cache: 'no-cache' });
      const changed = await saveVersion(cache, response);
      if (changed) {
        await notifyUpdateReady();
      }
    } catch {
      /* offline or incomplete download — keep current version untouched */
    } finally {
      pendingUpdateCheck = null;
    }
  })();
  return pendingUpdateCheck;
}

/** The saved page, or null unless every script and style it needs is saved too. */
async function matchSavedVersion(cache) {
  const page = await cache.match(INDEX_URL, { ignoreVary: true });
  if (!page) return null;
  const assetUrls = extractAssetUrls(await page.clone().text());
  const assets = await Promise.all(assetUrls.map((url) => cache.match(url, { ignoreVary: true })));
  return assets.every(Boolean) ? page : null;
}

async function precacheAppShell() {
  const cache = await caches.open(CACHE_NAME);
  await saveVersion(cache, await fetch(INDEX_URL, { cache: 'no-cache' }));

  // Icons are nice to have, so they may neither fail the install nor hold it up for long.
  const icons = STATIC_PRECACHE_URLS.map((url) =>
    fetchIntoCache(cache, url, { cache: 'no-cache' }).catch(() => {})
  );
  await Promise.race([Promise.all(icons), delay(ICONS_WAIT_MS)]);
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
          await fetchIntoCache(cache, url);
        } catch {
          /* retried the next time the app opens */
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
  } else if (event.data?.type === 'check-update') {
    event.waitUntil(checkForUpdate());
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

/**
 * Open the newest version when it can be fetched and saved quickly, and otherwise the saved one.
 * A slower download carries on in the background for the next visit (and notifies once ready).
 */
async function openApp(event) {
  const cache = await caches.open(CACHE_NAME);
  const saved = await matchSavedVersion(cache);
  // 'no-cache' revalidates past the 10 minutes that GitHub Pages lets browsers reuse the page
  const network = fetch(INDEX_URL, { cache: 'no-cache' });

  if (!saved) {
    try {
      const response = await network;
      event.waitUntil(saveVersion(cache, response.clone()).catch(() => {}));
      return response;
    } catch (error) {
      // An incomplete version can at least offer a retry.
      const incomplete = await cache.match(INDEX_URL, { ignoreVary: true });
      if (incomplete) return incomplete;
      throw error;
    }
  }

  let servedSaved = false;
  const update = network
    .then((response) => saveVersion(cache, response))
    .then((changed) => {
      if (changed && servedSaved) {
        return delay(300)
          .then(() => notifyUpdateReady())
          .then(() => true);
      }
      return true;
    })
    .catch(() => false);
  event.waitUntil(update);

  const updated = await Promise.race([update, delay(NAVIGATION_WAIT_MS)]);
  if (updated) {
    return (await cache.match(INDEX_URL, { ignoreVary: true })) || saved;
  }
  servedSaved = true;
  return saved;
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreVary: true });
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok && response.type === 'basic') {
    cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request, { ignoreVary: true });
  const networkPromise = fetch(request.url, { cache: 'no-cache' })
    .then((response) => {
      if (response && response.ok && response.type === 'basic') {
        cache.put(request, response.clone()).catch(() => {});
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
    // Other pages, such as the gallery, load straight from the network.
    if (![SCOPE_URL.href, INDEX_URL].includes(url.origin + url.pathname)) return;
    event.respondWith(openApp(event));
    return;
  }

  if (url.pathname.includes('/assets/')) {
    event.respondWith(cacheFirst(request));
    return;
  }

  event.respondWith(staleWhileRevalidate(request));
});
