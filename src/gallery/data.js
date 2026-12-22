import {
  SUIT_IDS,
  SUITS,
  MIN_CARD_VALUE,
  MAX_CARD_VALUE,
} from '../game/constants.js';
import {
  getCardThemes,
  getCardTheme,
  hasCardTheme,
  resolveCardArt,
  resolveCardBack,
  getThemeCoverage,
} from '../themes/index.js';

export const DEFAULT_GALLERY_THEME_ID = 'watercolor';

/**
 * Build the list of canonical cards for one suit (wager + 2..10).
 */
function buildSuitCards(suitId) {
  const cards = [
    { id: `${suitId}-w1`, suit: suitId, type: 'wager', value: 0, wagerIndex: 1 },
  ];
  for (let value = MIN_CARD_VALUE; value <= MAX_CARD_VALUE; value++) {
    cards.push({ id: `${suitId}-${value}`, suit: suitId, type: 'number', value });
  }
  return cards;
}

/**
 * Build the complete structured gallery model for any registered card theme
 * (including in-progress themes not yet selectable in the main game Settings).
 */
export function buildGalleryModel(themeId = DEFAULT_GALLERY_THEME_ID) {
  const resolvedId = hasCardTheme(themeId) ? themeId : DEFAULT_GALLERY_THEME_ID;
  const theme = getCardTheme(resolvedId);
  const coverage = getThemeCoverage(theme);
  const backArt = resolveCardBack(theme);

  const groups = SUIT_IDS.map((suitId) => {
    const suit = SUITS[suitId];
    const items = buildSuitCards(suitId).map((card) => {
      const art = resolveCardArt(theme, card, suit);
      const isWager = card.type === 'wager';
      const rankText = isWager ? '×' : String(card.value);
      const rankLabel = isWager ? 'Wager' : String(card.value);
      const assetPath =
        theme.artStyle === 'image'
          ? `themes/${theme.id}/${suit.breed}/${isWager ? 'wager' : card.value}.${theme.assetExt}`
          : null;

      return {
        id: card.id,
        kind: 'card',
        card,
        suitId,
        suit,
        isWager,
        rankText,
        rankLabel,
        title: `${suit.name} ${rankLabel} · ${suit.breedName}`,
        shortLabel: `${suit.breedName} ${rankText}`,
        art,
        hasArt: Boolean(art),
        focalPoint: art?.focalPoint || theme.artFocalPoint || '50% 66%',
        assetPath,
      };
    });

    const illustratedCount = items.filter((item) => item.hasArt).length;

    return {
      suitId,
      suit,
      items,
      illustratedCount,
      totalCount: items.length,
    };
  });

  const cardBack = backArt
    ? {
        id: `${theme.id}-card-back`,
        kind: 'back',
        suitId: null,
        suit: null,
        isWager: false,
        rankText: '',
        rankLabel: 'Card Back',
        title: `${theme.name} · Card Back`,
        shortLabel: 'Card Back',
        art: backArt,
        hasArt: true,
        focalPoint: '50% 50%',
        assetPath: `themes/${theme.id}/${theme.cardBack}`,
      }
    : null;

  return {
    theme,
    coverage,
    themes: getCardThemes().map((t) => ({
      theme: t,
      coverage: getThemeCoverage(t),
    })),
    groups,
    cardBack,
  };
}
