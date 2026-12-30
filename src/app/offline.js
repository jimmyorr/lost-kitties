import { isNative, setNativeKeepAwake } from './native.js';

const START_WAIT_MS = 3000;
const UPDATE_CHECK_MS = 60_000;

let wakeLockSentinel = null;
let wakeLockDesired = false;
let wakeLockPending = false;
let wakeLockListening = false;

async function requestWakeLock() {
  if (
    !wakeLockDesired ||
    wakeLockSentinel ||
    wakeLockPending ||
    typeof document === 'undefined' ||
    document.visibilityState !== 'visible'
  ) {
    return;
  }
  if (typeof navigator === 'undefined' || !('wakeLock' in navigator) || !navigator.wakeLock?.request) {
    return;
  }
  wakeLockPending = true;
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    if (!wakeLockDesired) {
      sentinel.release?.().catch(() => {});
      return;
    }
    wakeLockSentinel = sentinel;
    sentinel.addEventListener('release', () => {
      if (wakeLockSentinel === sentinel) wakeLockSentinel = null;
    });
  } catch {
    /* low battery, unsupported, or blocked — fail silently */
  } finally {
    wakeLockPending = false;
  }
}

/**
 * Keep the screen awake while an active game is on screen, releasing on landing/lobby/match-over
 * and re-acquiring automatically when returning from the background.
 */
export function setWakeLockActive(active) {
  if (isNative) {
    if (wakeLockDesired !== Boolean(active)) setNativeKeepAwake(active);
    wakeLockDesired = Boolean(active);
    return;
  }
  wakeLockDesired = Boolean(active);
  if (wakeLockDesired) {
    if (!wakeLockListening && typeof document !== 'undefined') {
      wakeLockListening = true;
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          requestWakeLock();
        }
      });
    }
    requestWakeLock();
  } else if (wakeLockSentinel) {
    const sentinel = wakeLockSentinel;
    wakeLockSentinel = null;
    sentinel.release?.().catch(() => {});
  }
}

function showUpdateToast() {
  if (typeof document === 'undefined' || document.querySelector('.pwa-update')) return;
  const bar = document.createElement('div');
  bar.className = 'pwa-update';
  bar.setAttribute('role', 'status');
  bar.setAttribute('aria-live', 'polite');

  const label = document.createElement('span');
  label.textContent = 'Update ready';

  const reloadBtn = document.createElement('button');
  reloadBtn.type = 'button';
  reloadBtn.className = 'pwa-update__reload';
  reloadBtn.textContent = 'Reload';
  reloadBtn.addEventListener('click', () => {
    reloadBtn.disabled = true;
    window.location.reload();
  });

  const dismissBtn = document.createElement('button');
  dismissBtn.type = 'button';
  dismissBtn.className = 'pwa-update__dismiss';
  dismissBtn.setAttribute('aria-label', 'Dismiss update notification');
  dismissBtn.textContent = '✕';
  dismissBtn.addEventListener('click', () => bar.remove());

  bar.append(label, reloadBtn, dismissBtn);
  document.body.appendChild(bar);
}

/**
 * Register the service worker, keep the active card theme's art available offline,
 * and notify the player with a non-intrusive toast when a newer version is cached.
 * `getArtUrls` returns the image URLs the current theme needs.
 */
export function setupOffline(getArtUrls) {
  // The iOS app ships with every file, so it needs no service worker.
  if (isNative || !import.meta.env?.PROD || !('serviceWorker' in navigator)) {
    return { cacheArt() {} };
  }

  const hadControllerAtBoot = Boolean(navigator.serviceWorker.controller);
  let lastUpdateCheck = Date.now();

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
      return reg;
    } catch {
      /* retried when the connection or the player comes back */
      return null;
    }
  }

  function checkForUpdate({ force = false } = {}) {
    if (navigator.onLine === false) return;
    const now = Date.now();
    if (!force && now - lastUpdateCheck < UPDATE_CHECK_MS) return;
    lastUpdateCheck = now;
    register({ update: true }).then((reg) => {
      const target = reg?.active || navigator.serviceWorker.controller;
      target?.postMessage({ type: 'check-update' });
    });
  }

  navigator.serviceWorker.addEventListener('message', (event) => {
    if (event.data?.type === 'update-ready') {
      showUpdateToast();
    }
  });

  let started = false;
  function start() {
    if (started) return;
    started = true;
    register();
    cacheArt();
    // Registering again also recovers from a first install that failed.
    window.addEventListener('online', () => checkForUpdate({ force: true }));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') checkForUpdate({ force: false });
    });
  }

  // Let the page finish first, but do not let stalled card art hold this up.
  window.addEventListener('load', start);
  setTimeout(start, START_WAIT_MS);
  // An updated worker may understand messages that the previous one ignored.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    cacheArt();
    if (hadControllerAtBoot) {
      showUpdateToast();
    }
  });

  return { cacheArt };
}
