/**
 * What the iOS app (Capacitor) does differently from the web app.
 * Every export is safe to call on the web, where it does nothing.
 */
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Keyboard } from '@capacitor/keyboard';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { Preferences } from '@capacitor/preferences';
import { StatusBar, Style } from '@capacitor/status-bar';

export const isNative = Capacitor.isNativePlatform();

/** The app's own address is capacitor://localhost, so invites link to the web app. */
export const WEB_APP_URL = 'https://sandbar.cowneck.com/';

const BACKUP_KEY = 'lost-kitties-backup-v1';
const STORAGE_PREFIX = 'lost-kitties';

/** The app's own entries in a Storage object, as a plain object. */
export function snapshotStorage(storage) {
  const entries = {};
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key?.startsWith(STORAGE_PREFIX)) entries[key] = storage.getItem(key);
  }
  return entries;
}

/** Put a snapshot back, unless the storage still holds data of its own. */
export function restoreSnapshot(storage, entries) {
  if (!entries || typeof entries !== 'object') return false;
  if (Object.keys(snapshotStorage(storage)).length > 0) return false;
  for (const [key, value] of Object.entries(entries)) {
    if (key.startsWith(STORAGE_PREFIX) && typeof value === 'string') storage.setItem(key, value);
  }
  return true;
}

/**
 * iOS may clear a web view's localStorage when the device runs low on space. Keep a copy in the
 * app's preferences, and bring it back before anything reads the saves.
 */
export async function setupNativeStorage() {
  if (!isNative) return;
  try {
    const { value } = await Preferences.get({ key: BACKUP_KEY });
    if (value) restoreSnapshot(localStorage, JSON.parse(value));
  } catch {
    /* start with what localStorage has */
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return;
    try {
      const value = JSON.stringify(snapshotStorage(localStorage));
      Preferences.set({ key: BACKUP_KEY, value }).catch(() => {});
    } catch {
      /* storage unavailable */
    }
  });
}

/** Match the status bar text to the app's theme, which can differ from the phone's. */
export function setNativeStatusBar(isDark) {
  if (!isNative) return;
  // Style.Dark is light text for a dark background
  StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light }).catch(() => {});
}

export function setNativeKeepAwake(active) {
  if (!isNative) return;
  (active ? KeepAwake.keepAwake() : KeepAwake.allowSleep()).catch(() => {});
}

/** iOS adds a bar with arrows and Done above the keyboard, which only web pages have. */
export function hideKeyboardBar() {
  if (!isNative) return;
  Keyboard.setAccessoryBarVisible({ isVisible: false }).catch(() => {});
}

/** Send an event to Firebase Analytics. */
export function logNativeEvent(name, params) {
  if (!isNative) return;
  // Loaded here because the plugin can't be imported in Node, where the tests run
  import('@capacitor-firebase/analytics')
    .then(({ FirebaseAnalytics }) => FirebaseAnalytics.logEvent({ name, params }))
    .catch(() => {});
}

const MOVE_ACTIONS = new Set([
  'play-expedition',
  'discard-selected',
  'draw-deck',
  'draw-discard',
  'undo-play',
  'start-match',
  'mp-start',
]);
const CHOICE_ACTIONS = new Set([
  'select-card',
  'toggle-sort',
  'set-sound',
  'set-theme',
  'setup-mode',
  'setup-difficulty',
  'setup-rounds',
  'mp-rounds',
]);

/** Which feedback the player's own action gets: a tap for a move, a tick for a choice. */
export function hapticForAction(action) {
  if (MOVE_ACTIONS.has(action)) return 'move';
  if (CHOICE_ACTIONS.has(action)) return 'choice';
  return null;
}

export function playActionHaptic(action) {
  if (!isNative) return;
  const kind = hapticForAction(action);
  if (kind === 'move') {
    Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
  } else if (kind === 'choice') {
    Haptics.selectionStart()
      .then(() => Haptics.selectionChanged())
      .then(() => Haptics.selectionEnd())
      .catch(() => {});
  }
}

/** A light tap, for the long press that opens a card. */
export function playTapHaptic() {
  if (isNative) {
    Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
    return;
  }
  try {
    navigator.vibrate?.(12);
  } catch {
    /* ignore vibration errors */
  }
}
