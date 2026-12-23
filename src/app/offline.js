const START_WAIT_MS = 3000;

/**
 * Register the service worker and keep the active card theme's art available offline.
 * `getArtUrls` returns the image URLs the current theme needs.
 */
export function setupOffline(getArtUrls) {
  if (!import.meta.env?.PROD || !('serviceWorker' in navigator)) {
    return { cacheArt() {} };
  }

  function cacheArt() {
    const urls = getArtUrls();
    if (urls.length === 0) return;
    navigator.serviceWorker.ready
      .then((reg) => reg.active?.postMessage({ type: 'cache-art', urls }))
      .catch(() => {
        /* offline art is best effort */
      });
  }

  async function register({ update = false } = {}) {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      if (update) await reg.update();
    } catch {
      /* retried when the connection or the player comes back */
    }
  }

  let started = false;
  function start() {
    if (started) return;
    started = true;
    register();
    cacheArt();
    // Registering again also recovers from a first install that failed.
    window.addEventListener('online', () => register({ update: true }));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') register({ update: true });
    });
  }

  // Let the page finish first, but do not let stalled card art hold this up.
  window.addEventListener('load', start);
  setTimeout(start, START_WAIT_MS);
  // An updated worker may understand messages that the previous one ignored.
  navigator.serviceWorker.addEventListener('controllerchange', cacheArt);

  return { cacheArt };
}
