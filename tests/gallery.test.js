import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { buildGalleryModel, DEFAULT_GALLERY_THEME_ID } from '../src/gallery/data.js';

describe('Card Art Gallery data model', () => {
  it('exposes all 50 illustrated cards + 2 card backs for all 6 illustrated themes', () => {
    for (const themeId of ['watercolor', 'risograph', 'ukiyoe', 'tarot', 'papercut', 'oil']) {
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

  it('falls back cleanly to the default gallery theme on unknown theme IDs', () => {
    const fallback = buildGalleryModel('nonexistent-theme');
    assert.equal(fallback.theme.id, DEFAULT_GALLERY_THEME_ID);
    assert.equal(fallback.coverage.isComplete, true);
  });

  it('lists all registered themes and supports minimal fallback cleanly', () => {
    const minimal = buildGalleryModel('minimal');
    assert.equal(minimal.theme.id, 'minimal');
    assert.equal(minimal.themes.length, 7);
    assert.equal(minimal.groups.reduce((sum, g) => sum + g.illustratedCount, 0), 0);
    assert.equal(minimal.cardBack, null);
  });
});
