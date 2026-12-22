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
  await page.locator('#btn-settings').focus();
  await page.keyboard.press('Space');

  await expect(page.locator('#modal-settings')).toBeVisible();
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
  await page.keyboard.press('e');
  await page.keyboard.press('Space');

  expect((await eventTypes(page)).slice(0, 2)).toEqual(['play', 'draw-deck']);
  await expect.poll(async () => (await readSave(page)).turnNumber).toBe(3);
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
  await expect(page.locator('#btn-settings')).toBeFocused();
});
