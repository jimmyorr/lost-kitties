import {
  DEFAULT_CARD_THEME_ID,
  DEFAULT_PREVIEW_CARDS,
  BREED_PREVIEW_CARDS,
  createThemeRegistry,
  getCardArtKey,
  hasCardArt,
  resolveRuntimeAssetUrl,
  resolveCardArt,
  resolveCardBack,
  getThemeAssetUrls,
  getThemeCoverage,
} from './registry.js';
import { minimalTheme } from './definitions/minimal.js';
import { watercolorTheme } from './definitions/watercolor.js';
import { risographTheme } from './definitions/risograph.js';
import { ukiyoeTheme } from './definitions/ukiyoe.js';
import { tarotTheme } from './definitions/tarot.js';
import { papercutTheme } from './definitions/papercut.js';
import { oilTheme } from './definitions/oil.js';

const registry = createThemeRegistry([
  minimalTheme,
  watercolorTheme,
  risographTheme,
  ukiyoeTheme,
  tarotTheme,
  papercutTheme,
  oilTheme,
]);

export const CARD_THEMES = registry.list();

export function getCardThemes() {
  return registry.list();
}

export function getSelectableCardThemes() {
  return registry.listSelectable();
}

export function registerCardTheme(definition) {
  return registry.register(definition);
}

export function getCardTheme(id) {
  return registry.get(id);
}

export function normalizeCardThemeId(id) {
  return registry.normalizeId(id);
}

export function hasCardTheme(id) {
  return registry.has(id);
}

export function hasSelectableCardTheme(id) {
  return registry.hasSelectable(id);
}

export {
  DEFAULT_CARD_THEME_ID,
  DEFAULT_PREVIEW_CARDS,
  BREED_PREVIEW_CARDS,
  createThemeRegistry,
  getCardArtKey,
  hasCardArt,
  resolveRuntimeAssetUrl,
  resolveCardArt,
  resolveCardBack,
  getThemeAssetUrls,
  getThemeCoverage,
};
