import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { SUITS, getSuitBreed } from '../src/game/constants.js';
import {
  DEFAULT_CARD_THEME_ID,
  DEFAULT_PREVIEW_CARDS,
  getCardThemes,
  getSelectableCardThemes,
  getCardTheme,
  normalizeCardThemeId,
  createThemeRegistry,
  getCardArtKey,
  resolveRuntimeAssetUrl,
  resolveCardArt,
  resolveCardBack,
  getThemeCoverage,
} from '../src/themes/index.js';

const PUBLIC_DIR = path.resolve(import.meta.dirname, '../public');

describe('Extensible card theme registry & 5-breed mapping', () => {
  it('maps the 5 suits to the 5 canonical cat breeds', () => {
    assert.equal(getSuitBreed('orange'), 'orange');
    assert.equal(getSuitBreed('void'), 'void');
    assert.equal(getSuitBreed('tuxedo'), 'birman');
    assert.equal(getSuitBreed('calico'), 'tabby');
    assert.equal(getSuitBreed('ragdoll'), 'blue');
    assert.equal(SUITS.calico.breedName, 'Tabby');
    assert.equal(SUITS.ragdoll.breedName, 'Blue');
    assert.equal(SUITS.tuxedo.breedName, 'Birman');
  });

  it('registers all themes and exposes only complete themes as selectable', () => {
    const ids = getCardThemes().map((t) => t.id);
    assert.deepEqual(ids, [
      'minimal',
      'watercolor',
      'risograph',
      'ukiyoe',
      'tarot',
      'papercut',
      'oil',
    ]);
    const selectableIds = getSelectableCardThemes().map((t) => t.id);
    assert.deepEqual(selectableIds, [
      'minimal',
      'watercolor',
      'risograph',
      'ukiyoe',
      'tarot',
      'papercut',
      'oil',
    ]);

    assert.equal(normalizeCardThemeId('unknown-theme'), DEFAULT_CARD_THEME_ID);
    assert.equal(normalizeCardThemeId(null), DEFAULT_CARD_THEME_ID);
    assert.equal(normalizeCardThemeId('watercolor'), 'watercolor');
    assert.equal(normalizeCardThemeId('risograph'), 'risograph');
    assert.equal(normalizeCardThemeId('ukiyoe'), 'ukiyoe');
    assert.equal(normalizeCardThemeId('tarot'), 'tarot');
    assert.equal(normalizeCardThemeId('papercut'), 'papercut');
    assert.equal(normalizeCardThemeId('oil'), 'oil');

    assert.deepEqual(
      DEFAULT_PREVIEW_CARDS.map((c) => `${c.suit}:${c.type === 'wager' ? 'wager' : c.value}`),
      ['calico:wager', 'calico:2', 'calico:6', 'calico:10']
    );
  });

  it('returns null art for Minimal and for unillustrated cards (graceful fallback)', () => {
    const minimal = getCardTheme('minimal');
    const orangeTwo = { id: 'orange-2', suit: 'orange', type: 'number', value: 2 };
    const voidTwo = { id: 'void-2', suit: 'void', type: 'number', value: 2 };
    const orangeThree = { id: 'orange-3', suit: 'orange', type: 'number', value: 3 };

    assert.equal(resolveCardArt(minimal, orangeTwo), null);

    const partialRegistry = createThemeRegistry([
      { id: 'minimal', name: 'Minimal', artStyle: 'minimal' },
      {
        id: 'wip-preview',
        name: 'WIP Preview',
        artStyle: 'image',
        availableArt: { orange: ['2', '10'] },
      },
    ]);
    const wip = partialRegistry.get('wip-preview');
    assert.equal(partialRegistry.normalizeId('wip-preview'), 'minimal');
    assert.equal(resolveCardArt(wip, voidTwo), null);
    assert.equal(resolveCardArt(wip, orangeThree), null);
    assert.ok(resolveCardArt(wip, orangeTwo));
  });

  it('validates all 6 illustrated themes as full 50-card decks + portrait & square backs on disk', () => {
    const completeThemeIds = ['watercolor', 'risograph', 'ukiyoe', 'tarot', 'papercut', 'oil'];
    const suits = ['orange', 'void', 'tuxedo', 'calico', 'ragdoll'];

    for (const themeId of completeThemeIds) {
      const theme = getCardTheme(themeId);
      const coverage = getThemeCoverage(theme);
      assert.equal(coverage.illustratedCount, 50, `Expected 50 cards for ${themeId}`);
      assert.equal(coverage.totalSlots, 50);
      assert.equal(coverage.isComplete, true);

      const back = resolveCardBack(theme);
      assert.ok(back && back.kind === 'image', `Expected portrait back for ${themeId}`);
      assert.ok(fs.existsSync(path.join(PUBLIC_DIR, back.url.replace(/^\.\//, ''))));

      const squareBack = resolveCardBack(theme, { variant: 'square' });
      assert.ok(squareBack && squareBack.kind === 'image', `Expected square back for ${themeId}`);
      assert.match(squareBack.url, /back-square\.webp$/);
      assert.ok(fs.existsSync(path.join(PUBLIC_DIR, squareBack.url.replace(/^\.\//, ''))));

      for (const suit of suits) {
        const wagerArt = resolveCardArt(theme, { id: `${suit}-w1`, suit, type: 'wager', value: 0, wagerIndex: 1 });
        assert.ok(wagerArt, `Expected wager art for ${themeId} ${suit}`);
        assert.ok(fs.existsSync(path.join(PUBLIC_DIR, wagerArt.url.replace(/^\.\//, ''))));

        for (let v = 2; v <= 10; v++) {
          const art = resolveCardArt(theme, { id: `${suit}-${v}`, suit, type: 'number', value: v });
          assert.ok(art, `Expected art for ${themeId} ${suit} ${v}`);
          assert.ok(fs.existsSync(path.join(PUBLIC_DIR, art.url.replace(/^\.\//, ''))));
        }
      }
    }
  });

  it('resolves all 5 breeds and Orange arc assets to existing WebP files in public/', () => {
    const sampleCards = [
      { id: 'orange-w1', suit: 'orange', type: 'wager', value: 0, wagerIndex: 1, expectedBreed: 'orange' },
      { id: 'orange-w3', suit: 'orange', type: 'wager', value: 0, wagerIndex: 3, expectedBreed: 'orange' },
      { id: 'orange-2', suit: 'orange', type: 'number', value: 2, expectedBreed: 'orange' },
      { id: 'orange-6', suit: 'orange', type: 'number', value: 6, expectedBreed: 'orange' },
      { id: 'orange-10', suit: 'orange', type: 'number', value: 10, expectedBreed: 'orange' },
      { id: 'void-10', suit: 'void', type: 'number', value: 10, expectedBreed: 'void' },
      { id: 'tuxedo-10', suit: 'tuxedo', type: 'number', value: 10, expectedBreed: 'birman' },
      { id: 'calico-10', suit: 'calico', type: 'number', value: 10, expectedBreed: 'tabby' },
      { id: 'ragdoll-10', suit: 'ragdoll', type: 'number', value: 10, expectedBreed: 'blue' },
    ];

    for (const theme of getCardThemes()) {
      if (theme.artStyle !== 'image') continue;

      const coverage = getThemeCoverage(theme);
      assert.equal(coverage.totalSlots, 50);
      assert.deepEqual(coverage.illustratedSuits, ['orange', 'void', 'tuxedo', 'calico', 'ragdoll']);
      assert.equal(coverage.illustratedCount, 50);

      for (const card of sampleCards) {
        const art = resolveCardArt(theme, card);
        assert.ok(art, `Expected art for ${theme.id} ${card.id}`);
        assert.equal(art.kind, 'image');
        assert.equal(art.breed, card.expectedBreed);
        const relPath = art.url.replace(/^\.\//, '');
        const absPath = path.join(PUBLIC_DIR, relPath);
        assert.ok(fs.existsSync(absPath), `Missing asset file on disk: ${absPath}`);
      }
    }
  });

  it('supports registering new image themes, wager variants, card backs, and procedural SVG themes', () => {
    const customRegistry = createThemeRegistry([
      { id: 'minimal', name: 'Minimal', artStyle: 'minimal' },
    ]);

    const variantTheme = customRegistry.register({
      id: 'kawaii-variants',
      name: 'Kawaii Variants',
      artStyle: 'image',
      wagerMode: 'variants',
      cardBack: 'back.webp',
      availableArt: 'all',
    });

    assert.equal(
      getCardArtKey({ suit: 'calico', type: 'wager', value: 0, wagerIndex: 2 }, 'variants'),
      'wager-2'
    );
    const wagerArt = resolveCardArt(variantTheme, {
      suit: 'calico',
      type: 'wager',
      value: 0,
      wagerIndex: 2,
    });
    assert.equal(wagerArt.url, './themes/kawaii-variants/tabby/wager-2.webp');
    assert.deepEqual(resolveCardBack(variantTheme), {
      kind: 'image',
      url: './themes/kawaii-variants/back.webp',
    });
    assert.equal(getThemeCoverage(variantTheme).totalSlots, 60);
    assert.equal(getThemeCoverage(variantTheme).isComplete, true);

    const svgTheme = customRegistry.register({
      id: 'vector-cats',
      name: 'Vector Cats',
      artStyle: 'svg',
      renderArt: (card) => `<svg data-card="${card.id}"></svg>`,
    });
    const svgArt = resolveCardArt(svgTheme, { id: 'void-5', suit: 'void', type: 'number', value: 5 });
    assert.equal(svgArt.kind, 'svg');
    assert.equal(svgArt.html, '<svg data-card="void-5"></svg>');

    assert.throws(
      () => customRegistry.register({ id: 'Bad ID!', name: 'Bad' }),
      /Invalid card theme id/
    );
  });

  it('resolves runtime asset URLs reliably across dev servers, subpath proxies, and production bundles', () => {
    assert.equal(
      resolveRuntimeAssetUrl('./themes/watercolor/tabby/2.webp', 'file:///workspace/src/themes/registry.js'),
      './themes/watercolor/tabby/2.webp'
    );
    assert.equal(
      resolveRuntimeAssetUrl(
        './themes/watercolor/tabby/2.webp',
        'http://localhost:5173/src/themes/registry.js?t=12345'
      ),
      'http://localhost:5173/themes/watercolor/tabby/2.webp'
    );
    assert.equal(
      resolveRuntimeAssetUrl(
        './themes/watercolor/tabby/2.webp',
        'https://preview.example.com/proxy/5173/src/themes/registry.js'
      ),
      'https://preview.example.com/proxy/5173/themes/watercolor/tabby/2.webp'
    );
    assert.equal(
      resolveRuntimeAssetUrl(
        './themes/watercolor/back.webp',
        'https://lost.cowneck.com/assets/index-abc123.js'
      ),
      'https://lost.cowneck.com/themes/watercolor/back.webp'
    );
    assert.equal(
      resolveRuntimeAssetUrl(
        './themes/watercolor/back.webp',
        'https://jimmyorr.github.io/lost-kitties/assets/index-abc123.js'
      ),
      'https://jimmyorr.github.io/lost-kitties/themes/watercolor/back.webp'
    );
  });
});
