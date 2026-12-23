import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { buildGalleryModel, DEFAULT_GALLERY_THEME_ID } from '../src/gallery/data.js';

describe('Card Art Gallery data model', () => {
  it('exposes all 50 illustrated cards + 2 card backs for complete illustrated themes', () => {
    for (const themeId of ['watercolor', 'risograph', 'ukiyoe', 'tarot']) {
      const model = buildGalleryModel(themeId);
      assert.equal(model.theme.id, themeId);
      assert.equal(model.coverage.isComplete, true);
      assert.equal(model.groups.length, 5);

      const totalCards = model.groups.reduce((sum, g) => sum + g.items.length, 0);
      const illustratedCards = model.groups.reduce((sum, g) => sum + g.illustratedCount, 0);
      assert.equal(totalCards, 50);
      assert.equal(illustratedCards, 50);
      assert.ok(model.cardBack && model.cardBack.hasArt);
      assert.equal(model.cardBack.assetPath, `themes/${themeId}/back.webp`);
      assert.ok(model.cardBackSquare && model.cardBackSquare.hasArt);
      assert.equal(model.cardBackSquare.assetPath, `themes/${themeId}/back-square.webp`);
      assert.equal(model.cardBacks.length, 2);
    }
  });

  it('includes in-progress themes with accurate illustrated counts and falls back cleanly on unknown theme IDs', () => {
    const papercut = buildGalleryModel('papercut');
    assert.equal(papercut.theme.id, 'papercut');
    assert.equal(papercut.coverage.isComplete, false);
    const illustrated = papercut.groups.reduce((sum, g) => sum + g.illustratedCount, 0);
    assert.equal(illustrated, 8);
    assert.equal(papercut.cardBack, null);

    const fallback = buildGalleryModel('nonexistent-theme');
    assert.equal(fallback.theme.id, DEFAULT_GALLERY_THEME_ID);
  });

  it('lists all registered themes and supports minimal fallback cleanly', () => {
    const minimal = buildGalleryModel('minimal');
    assert.equal(minimal.theme.id, 'minimal');
    assert.equal(minimal.themes.length, 6);
    assert.equal(minimal.groups.reduce((sum, g) => sum + g.illustratedCount, 0), 0);
    assert.equal(minimal.cardBack, null);
  });
});
