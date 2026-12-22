import { SUIT_IDS, MIN_CARD_VALUE, MAX_CARD_VALUE, getSuitBreed } from '../game/constants.js';
import { createDeck } from '../game/engine.js';

export const DEFAULT_CARD_THEME_ID = 'minimal';

export const DEFAULT_PREVIEW_CARDS = Object.freeze([
  Object.freeze({ id: 'preview-tabby-w1', suit: 'calico', type: 'wager', value: 0, wagerIndex: 1 }),
  Object.freeze({ id: 'preview-tabby-2', suit: 'calico', type: 'number', value: 2 }),
  Object.freeze({ id: 'preview-tabby-6', suit: 'calico', type: 'number', value: 6 }),
  Object.freeze({ id: 'preview-tabby-10', suit: 'calico', type: 'number', value: 10 }),
]);

export const BREED_PREVIEW_CARDS = Object.freeze([
  Object.freeze({ id: 'preview-breed-orange-10', suit: 'orange', type: 'number', value: 10 }),
  Object.freeze({ id: 'preview-breed-void-10', suit: 'void', type: 'number', value: 10 }),
  Object.freeze({ id: 'preview-breed-birman-10', suit: 'tuxedo', type: 'number', value: 10 }),
  Object.freeze({ id: 'preview-breed-tabby-10', suit: 'calico', type: 'number', value: 10 }),
  Object.freeze({ id: 'preview-breed-blue-10', suit: 'ragdoll', type: 'number', value: 10 }),
]);

const VALID_ART_STYLES = new Set(['minimal', 'image', 'svg']);
const VALID_WAGER_MODES = new Set(['single', 'variants']);

/**
 * Compute the canonical art key for a card under a given wager mode.
 * - 'single': all 3 wager cards share 'wager'
 * - 'variants': wager cards resolve to 'wager-1', 'wager-2', 'wager-3'
 * - number cards always resolve to String(card.value) ('2'..'10')
 */
export function getCardArtKey(card, wagerMode = 'single') {
  if (!card) return null;
  if (card.type === 'wager') {
    if (wagerMode === 'variants' && card.wagerIndex) {
      return `wager-${card.wagerIndex}`;
    }
    return 'wager';
  }
  return String(card.value);
}

/**
 * Resolve the canonical art directory / breed key for a suit ID.
 */
function getSuitArtEntry(availableArt, suitId) {
  if (!availableArt || availableArt === 'all') return availableArt;
  const breed = getSuitBreed(suitId);
  return availableArt[breed] || availableArt[suitId] || null;
}

/**
 * Normalize and freeze a theme definition so callers can safely read defaults.
 */
function normalizeThemeDefinition(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Card theme definition must be an object.');
  }
  const id = String(raw.id || '').trim();
  if (!id || !/^[a-z0-9-]+$/.test(id)) {
    throw new Error(`Invalid card theme id "${raw.id}". Use lowercase letters, numbers, and hyphens.`);
  }
  const name = String(raw.name || id).trim();
  const shortName = String(raw.shortName || name).trim();
  const description = String(raw.description || '').trim();
  const artStyle = VALID_ART_STYLES.has(raw.artStyle) ? raw.artStyle : 'minimal';
  const wagerMode = VALID_WAGER_MODES.has(raw.wagerMode) ? raw.wagerMode : 'single';
  const assetBase = raw.assetBase ? String(raw.assetBase).replace(/\/+$/, '') : `./themes/${id}`;
  const assetExt = String(raw.assetExt || 'webp').replace(/^\.+/, '');
  const artFocalPoint = String(raw.artFocalPoint || '55% 74%');
  const focalPoints = raw.focalPoints && typeof raw.focalPoints === 'object' ? { ...raw.focalPoints } : {};
  const cardBack = raw.cardBack ? String(raw.cardBack).replace(/^\/+/, '') : null;
  const cardBackSquare = raw.cardBackSquare ? String(raw.cardBackSquare).replace(/^\/+/, '') : null;
  const renderArt = typeof raw.renderArt === 'function' ? raw.renderArt : null;

  let availableArt = null;
  if (raw.availableArt === 'all') {
    availableArt = 'all';
  } else if (raw.availableArt && typeof raw.availableArt === 'object') {
    availableArt = {};
    for (const [key, keys] of Object.entries(raw.availableArt)) {
      const normalizedKey = getSuitBreed(key);
      availableArt[normalizedKey] = keys === 'all' ? 'all' : new Set(Array.from(keys || [], String));
    }
  }

  return Object.freeze({
    id,
    name,
    shortName,
    description,
    artStyle,
    wagerMode,
    assetBase,
    assetExt,
    artFocalPoint,
    focalPoints,
    cardBack,
    cardBackSquare,
    renderArt,
    availableArt,
    previewCards: Array.isArray(raw.previewCards) && raw.previewCards.length > 0
      ? raw.previewCards
      : DEFAULT_PREVIEW_CARDS,
    breedPreviewCards: Array.isArray(raw.breedPreviewCards) && raw.breedPreviewCards.length > 0
      ? raw.breedPreviewCards
      : BREED_PREVIEW_CARDS,
  });
}

/**
 * Determine whether a theme provides custom artwork for a specific card.
 */
export function hasCardArt(theme, card) {
  if (!theme || !card) return false;
  if (theme.artStyle === 'minimal') return false;
  if (theme.artStyle === 'svg') {
    return typeof theme.renderArt === 'function';
  }
  if (theme.artStyle !== 'image') return false;
  if (theme.availableArt === 'all') return true;
  if (!theme.availableArt) return false;

  const suitEntry = getSuitArtEntry(theme.availableArt, card.suit);
  if (!suitEntry) return false;
  if (suitEntry === 'all') return true;

  const key = getCardArtKey(card, theme.wagerMode);
  return suitEntry.has(key) || (card.type === 'wager' && suitEntry.has('wager'));
}

/**
 * Resolve a relative public asset path (`./themes/...`) against the app's actual
 * mounted root derived from `import.meta.url` in the browser. This prevents broken
 * relative URLs when hosted behind subpath proxies or URLs without a trailing slash,
 * while keeping pure `./themes/...` paths in Node tests.
 */
export function resolveRuntimeAssetUrl(relativePath, moduleUrl = import.meta.url) {
  if (!relativePath || !relativePath.startsWith('./')) {
    return relativePath;
  }
  const clean = relativePath.slice(2);
  if (typeof moduleUrl === 'string' && /^https?:\/\//i.test(moduleUrl)) {
    const devIdx = moduleUrl.indexOf('/src/themes/');
    if (devIdx !== -1) {
      return `${moduleUrl.slice(0, devIdx + 1)}${clean}`;
    }
    const assetsIdx = moduleUrl.indexOf('/assets/');
    if (assetsIdx !== -1) {
      return `${moduleUrl.slice(0, assetsIdx + 1)}${clean}`;
    }
  }
  return relativePath;
}

/**
 * Resolve the layered card art payload for a card in the given theme.
 * Returns null when the card should render with the Minimal fallback layout.
 */
export function resolveCardArt(theme, card, suitMeta = null) {
  if (!hasCardArt(theme, card)) return null;
  const artKey = getCardArtKey(card, theme.wagerMode);
  const breed = getSuitBreed(card.suit);

  if (theme.artStyle === 'svg') {
    const html = theme.renderArt(card, suitMeta);
    return html ? { kind: 'svg', html, artKey, breed } : null;
  }

  // Fallback to shared 'wager' asset if variants mode is enabled but only 'wager' exists
  let resolvedKey = artKey;
  const suitEntry = getSuitArtEntry(theme.availableArt, card.suit);
  if (
    card.type === 'wager' &&
    suitEntry instanceof Set &&
    !suitEntry.has(artKey) &&
    suitEntry.has('wager')
  ) {
    resolvedKey = 'wager';
  }

  const specificFocal =
    theme.focalPoints[`${breed}:${resolvedKey}`] ||
    theme.focalPoints[`${card.suit}:${resolvedKey}`] ||
    theme.focalPoints[resolvedKey] ||
    theme.artFocalPoint;

  return {
    kind: 'image',
    url: resolveRuntimeAssetUrl(`${theme.assetBase}/${breed}/${resolvedKey}.${theme.assetExt}`),
    artKey: resolvedKey,
    breed,
    focalPoint: specificFocal,
  };
}

/**
 * Resolve optional custom card back art for deck / hidden hands.
 * Pass `{ variant: 'square' }` to prefer `cardBackSquare` when provided.
 */
export function resolveCardBack(theme, { variant = 'portrait' } = {}) {
  if (!theme) return null;
  const file = variant === 'square' && theme.cardBackSquare ? theme.cardBackSquare : theme.cardBack;
  if (!file) return null;
  return {
    kind: 'image',
    url: resolveRuntimeAssetUrl(`${theme.assetBase}/${file}`),
  };
}

/**
 * List every image a theme can show, for offline caching.
 */
export function getThemeAssetUrls(theme) {
  const urls = new Set();
  for (const card of createDeck()) {
    const art = resolveCardArt(theme, card);
    if (art?.kind === 'image') urls.add(art.url);
  }
  const back = resolveCardBack(theme);
  if (back) urls.add(back.url);
  const squareBack = resolveCardBack(theme, { variant: 'square' });
  if (squareBack) urls.add(squareBack.url);
  return [...urls];
}

/**
 * Calculate how many unique card art slots a theme currently covers.
 * Standard single-wager deck = 5 suits × 10 unique faces (wager + 2..10) = 50 slots.
 */
export function getThemeCoverage(theme) {
  const uniquePerSuit = (MAX_CARD_VALUE - MIN_CARD_VALUE + 1) + (theme?.wagerMode === 'variants' ? 3 : 1);
  const totalSlots = SUIT_IDS.length * uniquePerSuit;

  if (!theme || theme.artStyle === 'minimal') {
    return { illustratedCount: 0, totalSlots, illustratedSuits: [], isComplete: true };
  }
  if (theme.artStyle === 'svg' || theme.availableArt === 'all') {
    return {
      illustratedCount: totalSlots,
      totalSlots,
      illustratedSuits: [...SUIT_IDS],
      isComplete: true,
    };
  }
  if (!theme.availableArt) {
    return { illustratedCount: 0, totalSlots, illustratedSuits: [], isComplete: false };
  }

  let count = 0;
  const illustratedSuits = [];
  for (const suitId of SUIT_IDS) {
    const entry = getSuitArtEntry(theme.availableArt, suitId);
    if (!entry) continue;
    const suitCount = entry === 'all' ? uniquePerSuit : entry.size;
    if (suitCount > 0) {
      illustratedSuits.push(suitId);
      count += Math.min(suitCount, uniquePerSuit);
    }
  }

  return {
    illustratedCount: count,
    totalSlots,
    illustratedSuits,
    isComplete: count >= totalSlots,
  };
}

/**
 * Create an isolated, extensible card theme registry.
 */
export function createThemeRegistry(initialThemes = []) {
  const order = [];
  const map = new Map();

  function register(rawTheme) {
    const theme = normalizeThemeDefinition(rawTheme);
    if (!map.has(theme.id)) {
      order.push(theme.id);
    }
    map.set(theme.id, theme);
    return theme;
  }

  function list() {
    return order.map((id) => map.get(id));
  }

  function listSelectable() {
    return list().filter((theme) => getThemeCoverage(theme).isComplete);
  }

  function has(id) {
    return map.has(id);
  }

  function hasSelectable(id) {
    return map.has(id) && getThemeCoverage(map.get(id)).isComplete;
  }

  function normalizeId(id) {
    if (typeof id === 'string' && hasSelectable(id)) return id;
    return map.has(DEFAULT_CARD_THEME_ID) ? DEFAULT_CARD_THEME_ID : order[0] || DEFAULT_CARD_THEME_ID;
  }

  function get(id) {
    if (typeof id === 'string' && map.has(id)) return map.get(id);
    return map.get(normalizeId(id));
  }

  for (const raw of initialThemes) {
    register(raw);
  }

  return {
    register,
    list,
    listSelectable,
    has,
    hasSelectable,
    normalizeId,
    get,
  };
}
