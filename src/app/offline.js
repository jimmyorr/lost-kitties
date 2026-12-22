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

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') {
            reg.update().catch(() => {});
          }
        });
      })
      .catch(() => {
        /* ignore SW registration errors */
      });
    cacheArt();
  });
  // An updated worker may understand messages that the previous one ignored.
  navigator.serviceWorker.addEventListener('controllerchange', cacheArt);

  return { cacheArt };
}
