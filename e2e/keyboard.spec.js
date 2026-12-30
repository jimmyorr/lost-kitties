import { test, expect, startPassAndPlay, startSolo, eventTypes, readSave } from './helpers.js';

const laneFor = {
  play: '.expedition-col[data-action="play-expedition"]',
  discard: '.discard-slot[data-action="discard-selected"]',
};

for (const key of ['Space', 'Enter']) {
  for (const [type, lane] of Object.entries(laneFor)) {
    test(`${key} on a focused lane only does one thing (${type})`, async ({ page }) => {
      await startPassAndPlay(page);
      await page.keyboard.press('1');
      await page.locator(lane).focus();
      await page.keyboard.press(key);

      expect(await eventTypes(page)).toEqual([type]);
      await expect(page.locator('#btn-draw-deck')).toBeFocused();
    });
  }
}

test('Space activates a focused button instead of drawing', async ({ page }) => {
  await startPassAndPlay(page);
  await page.keyboard.press('1');
  await page.keyboard.press('d');
  await page.locator('#btn-menu').focus();
  await page.keyboard.press('Space');

  await expect(page.locator('#modal-menu')).toBeVisible();
  expect(await eventTypes(page)).toEqual(['discard']);
});

test('browser shortcuts do not discard or select cards', async ({ page }) => {
  await startPassAndPlay(page);
  await page.keyboard.press('1');
  await page.keyboard.press('Control+d');
  await page.keyboard.press('Meta+d');
  await page.keyboard.press('Control+2');

  expect(await eventTypes(page)).toEqual([]);
  await expect(page.locator('button.hand-card').first()).toHaveAttribute('aria-pressed', 'true');
});

test('a full turn works with shortcuts alone', async ({ page }) => {
  await startSolo(page);
  await page.keyboard.press('1');
  await page.keyboard.press('p');
  await page.keyboard.press('Space');

  expect((await eventTypes(page)).slice(0, 2)).toEqual(['play', 'draw-deck']);
  await expect.poll(async () => (await readSave(page)).turnNumber).toBe(3);
});

test('arrows select cards and badges switch by phase', async ({ page }) => {
  await startPassAndPlay(page);
  await expect(page.locator('.hand-card__key')).toHaveCount(8);

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('button.hand-card').nth(0)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#btn-quick-play .keycap')).toHaveText('P');
  await expect(page.locator('#btn-quick-discard .keycap')).toHaveText('D');

  await page.keyboard.press('ArrowRight');
  await expect(page.locator('button.hand-card').nth(1)).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('d');
  // Draw phase hides hand 1-8 badges and shows 6 on the deck panel
  await expect(page.locator('.hand-card__key')).toHaveCount(0);
  await expect(page.locator('.deck-panel .slot-key')).toHaveText('6');

  await page.keyboard.press('6');
  expect(await eventTypes(page)).toEqual(['discard', 'draw-deck']);
});

test('1-5 draws from an unlocked discard pile during the draw phase', async ({ page }) => {
  await startPassAndPlay(page);
  // Turn 1: Player 1 discards card 1 and draws from deck with 6
  await page.keyboard.press('1');
  await page.keyboard.press('d');
  const firstDiscardedSuit = (await readSave(page)).justDiscardedSuit;
  const suitOrder = ['orange', 'void', 'tuxedo', 'calico', 'ragdoll'];
  const firstSuitKey = String(suitOrder.indexOf(firstDiscardedSuit) + 1);

  // Locked pile cannot be drawn by pressing its column number
  await page.keyboard.press(firstSuitKey);
  expect(await eventTypes(page)).toEqual(['discard']);

  await page.keyboard.press('6');
  await page.locator('#btn-reveal-hand').click();

  // Turn 2: Player 2 plays card 1 to an expedition, then takes Player 1's discard with 1-5
  await page.keyboard.press('1');
  await page.keyboard.press('p');
  await expect(page.locator(`#discard-${firstDiscardedSuit} .slot-key`)).toHaveText(firstSuitKey);

  await page.keyboard.press(firstSuitKey);
  expect(await eventTypes(page)).toEqual(['discard', 'draw-deck', 'play', 'draw-discard']);
});

test('holding Enter does not run on into the draw', async ({ page }) => {
  await startPassAndPlay(page);
  await page.keyboard.press('1');
  await page.locator('#btn-quick-discard').focus();
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');

  expect(await eventTypes(page)).toEqual(['discard']);
});

test('focus stays on a card when it is selected', async ({ page }) => {
  await startPassAndPlay(page);
  const card = page.locator('button.hand-card').nth(3);
  await card.focus();
  await page.keyboard.press('Enter');

  await expect(card).toHaveAttribute('aria-pressed', 'true');
  await expect(card).toBeFocused();
});

test('focus moves into a dialog, stays there, and returns on close', async ({ page }) => {
  await startPassAndPlay(page);
  await page.locator('#btn-menu').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#modal-menu')).toBeFocused();
  await page.locator('#btn-settings').focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#modal-settings')).toBeFocused();

  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('Tab');
    const behind = await page.evaluate(() => Boolean(document.activeElement.closest('.app-shell')));
    expect(behind).toBe(false);
  }

  await page.keyboard.press('Escape');
  await expect(page.locator('#modal-settings')).toHaveCount(0);
  await expect(page.locator('#btn-menu')).toBeFocused();
});

test('Shift+? opens the shortcuts dialog and ? or Escape closes it', async ({ page }) => {
  await startPassAndPlay(page);
  const firstCard = page.locator('button.hand-card').first();
  await firstCard.focus();

  await page.keyboard.press('Shift+?');
  await expect(page.locator('#modal-shortcuts')).toBeVisible();
  await expect(page.locator('#modal-shortcuts')).toBeFocused();

  // Pressing ? again toggles it closed and restores focus
  await page.keyboard.press('Shift+?');
  await expect(page.locator('#modal-shortcuts')).toHaveCount(0);
  await expect(firstCard).toBeFocused();

  // Opening again and closing with Escape also works
  await page.keyboard.press('Shift+?');
  await expect(page.locator('#modal-shortcuts')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#modal-shortcuts')).toHaveCount(0);
});
