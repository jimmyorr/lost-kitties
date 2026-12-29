import {
  test,
  expect,
  startPassAndPlay,
  startSolo,
  nearRoundEnd,
  readSave,
  eventTypes,
  writeSave,
} from './helpers.js';

test('reloading before Start still shows the landing screen', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#landing-screen')).toBeVisible();
  await expect(page.locator('.landing-fan .fan-card')).toHaveCount(5);
  await page.reload();
  await expect(page.locator('#landing-screen')).toBeVisible();
});

test('a started match survives a reload and can be resumed from the landing screen', async ({ page }) => {
  await startPassAndPlay(page);
  const before = await readSave(page);
  await page.reload();
  await expect(page.locator('#landing-screen')).toHaveCount(0);
  expect(await readSave(page)).toEqual(before);

  await page.locator('#btn-new-game').click();
  await expect(page.locator('#landing-screen')).toBeVisible();
  await expect(page.locator('#btn-resume-game')).toBeVisible();
  await page.locator('#btn-resume-game').click();
  await expect(page.locator('#landing-screen')).toHaveCount(0);
  expect(await readSave(page)).toEqual(before);
});

test('a damaged save falls back to the landing screen', async ({ page }) => {
  await page.goto('/');
  await writeSave(page, { players: [{}, {}], discards: {} });
  await expect(page.locator('#landing-screen')).toBeVisible();
  await page.locator('#btn-start-match').click();
  await expect(page.locator('button.hand-card')).toHaveCount(8);
});

test('typed player names survive other setup changes', async ({ page }) => {
  await page.goto('/');
  await page.locator('#opt-mode-pnp').click();
  await page.locator('#input-p1-name').fill('Miso');
  await page.locator('[data-action="setup-rounds"][data-value="1"]').click();
  await expect(page.locator('#input-p1-name')).toHaveValue('Miso');
  await page.locator('#btn-start-match').click();
  await expect(page.locator('#pass-title')).toHaveText('Pass to Miso');
});

test('undo takes back a play or discard before drawing and disappears after drawing', async ({ page }) => {
  await startPassAndPlay(page);
  const firstCard = page.locator('button.hand-card').first();
  const cardId = await firstCard.getAttribute('data-card-id');

  // Play to expedition, then undo via button
  await firstCard.click();
  await page.locator('#btn-quick-play').click();
  await expect(page.locator('#btn-undo')).toBeVisible();
  await expect(page.locator('button.hand-card')).toHaveCount(7);

  await page.locator('#btn-undo').click();
  await expect(page.locator('#btn-undo')).toHaveCount(0);
  await expect(page.locator('button.hand-card')).toHaveCount(8);
  await expect(page.locator(`#hand-card-${cardId}`)).toHaveAttribute('aria-pressed', 'true');
  expect(await eventTypes(page)).toEqual([]);

  // Discard, then undo via keyboard U
  await page.keyboard.press('d');
  await expect(page.locator('#btn-undo')).toBeVisible();
  await page.keyboard.press('u');
  await expect(page.locator('#btn-undo')).toHaveCount(0);
  await expect(page.locator('button.hand-card')).toHaveCount(8);
  expect(await eventTypes(page)).toEqual([]);

  // Discard and draw -> undo is no longer available
  await page.keyboard.press('d');
  await page.keyboard.press('Space');
  await expect(page.locator('#btn-undo')).toHaveCount(0);
  expect(await eventTypes(page)).toEqual(['discard', 'draw-deck']);
});

test('a round ends in the summary and the next one deals', async ({ page }) => {
  await startPassAndPlay(page);
  await writeSave(page, nearRoundEnd(await readSave(page)));
  await page.locator('button.hand-card').first().click();
  await page.locator('#btn-quick-discard').click();
  await page.locator('#btn-draw-deck').click();
  await expect(page.locator('#modal-summary')).toBeVisible();

  await page.locator('#btn-next-round').click();
  await page.locator('#btn-reveal-hand').click();
  await expect(page.locator('#round-indicator')).toHaveText('R2/3');
  await expect(page.locator('#deck-count')).toHaveText('44');
});

for (const colorScheme of ['light', 'dark']) {
  test(`suit names are readable in the ${colorScheme} score table`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await startPassAndPlay(page);
    await writeSave(page, nearRoundEnd(await readSave(page)));
    await page.keyboard.press('1');
    await page.keyboard.press('d');
    await page.keyboard.press('Space');

    const ratios = await page.locator('.suit-cell').evaluateAll((cells) => {
      const luminance = (color) => {
        const [r, g, b] = color
          .match(/[\d.]+/g)
          .slice(0, 3)
          .map((c) => c / 255)
          .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      return cells.map((cell) => {
        const card = cell.closest('.modal-card');
        const pair = [getComputedStyle(cell).color, getComputedStyle(card).backgroundColor];
        const [dark, light] = pair.map(luminance).sort((a, b) => a - b);
        return (light + 0.05) / (dark + 0.05);
      });
    });
    expect(ratios).toHaveLength(5);
    for (const ratio of ratios) expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
}

test('the drawn card animates once, not again during the AI turn', async ({ page }) => {
  await startSolo(page);
  await page.evaluate(() => {
    window.popIns = 0;
    document.addEventListener('animationstart', (event) => {
      if (event.animationName === 'popIn') window.popIns += 1;
    });
  });
  await page.keyboard.press('1');
  await page.keyboard.press('d');
  await page.keyboard.press('Space');
  await expect.poll(async () => (await readSave(page)).turnNumber).toBe(3);
  expect(await page.evaluate(() => window.popIns)).toBe(1);
});

test.describe('touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a long press opens the card viewer and a tap closes it', async ({ page }) => {
    await page.goto('/');
    await page.locator('#btn-start-match').tap();
    const card = page.locator('button.hand-card').first();
    const box = await card.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const touchPoints = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];

    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
    await expect(page.locator('#card-lightbox')).toBeVisible();
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.locator('#card-lightbox')).toBeVisible();

    await page.touchscreen.tap(195, 750);
    await expect(page.locator('#card-lightbox')).toHaveCount(0);

    // Clicks are ignored for a moment after a long press is released.
    await page.waitForTimeout(450);
    await card.tap();
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#btn-quick-play').tap();
    await expect(page.locator('#btn-draw-deck')).toBeEnabled();
  });

  test('the home screen scrolls from its cards, which still open on a tap', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 420 });
    await page.goto('/');
    const card = page.locator('.fan-card--2');
    const box = await card.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const cdp = await page.context().newCDPSession(page);
    const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });

    await send('touchStart', [{ x, y }]);
    for (let i = 1; i <= 8; i++) await send('touchMove', [{ x, y: y - i * 12 }]);
    await send('touchEnd', []);
    const shell = page.locator('.landing-shell');
    await expect.poll(() => shell.evaluate((el) => el.scrollTop)).toBeGreaterThan(30);
    await expect(page.locator('#card-lightbox')).toHaveCount(0);

    await shell.evaluate((el) => el.scrollTo(0, 0));
    await card.tap();
    await expect(page.locator('#card-lightbox')).toBeVisible();
  });

  test('the deck pile only draws once a card has been moved', async ({ page }) => {
    await startSolo(page);
    const deck = page.locator('#btn-quick-draw');
    await expect(deck).toBeDisabled();
    await expect(deck).toHaveText('44');

    await page.locator('button.hand-card').first().tap();
    await page.locator('#btn-quick-discard').tap();
    await expect(deck).toHaveText(/Draw\s*44/);
    await deck.tap();
    expect((await eventTypes(page)).slice(0, 2)).toEqual(['discard', 'draw-deck']);
  });

  test("the AI's move is shown in full and its card flashes", async ({ page }) => {
    await startSolo(page);
    await page.locator('button.hand-card').first().tap();
    await page.locator('#btn-quick-discard').tap();
    await page.locator('#btn-quick-draw').tap();
    await expect.poll(async () => (await readSave(page)).turnNumber).toBe(3);

    const { cardId } = (await readSave(page)).lastBoardMove;
    await expect(page.locator('.card--flash')).toHaveAttribute('data-key', cardId);
    const prompt = page.locator('#turn-prompt');
    await expect(prompt).toHaveText(/^\s*AI\s+(played|discarded)\s+\w+ (×|\d+)/);
    expect(await prompt.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  });

  test('Play shows the column score before and after', async ({ page }) => {
    await startSolo(page);
    await page.locator('button.hand-card[data-inspect-type="number"]').first().tap();
    await expect(page.locator('#btn-quick-play')).toHaveText(/Play\s+0 → -1\d/);
  });

  test('starting a game by touch does not ring the first card', async ({ page }) => {
    await page.goto('/');
    // Safari does not focus a tapped button, so focus moves on from the dialog itself.
    const start = page.locator('#btn-start-match');
    await start.dispatchEvent('pointerdown');
    await start.dispatchEvent('click');
    const card = page.locator('button.hand-card').first();
    await expect(card).toBeFocused();
    await expect(card).toHaveCSS('outline-style', 'none');

    await page.keyboard.press('Tab');
    await expect(page.locator('button.hand-card').nth(1)).toHaveCSS('outline-style', 'solid');
  });
});

test('opening Card gallery from the main menu returns to the main menu and applies a chosen deck', async ({
  page,
}) => {
  await startSolo(page);
  await page.locator('#btn-new-game').click();
  await expect(page.locator('#landing-screen')).toBeVisible();
  await expect(page.locator('#btn-resume-game')).toBeVisible();

  await page.locator('#link-landing-gallery').click();
  await expect(page.locator('#gallery-back-link')).toContainText('Menu');
  await expect(page.locator('#btn-use-deck')).toBeVisible();

  await page.locator('#btn-use-deck').click();
  await expect(page.locator('#gallery-active-deck')).toContainText('Active deck');

  await page.locator('#gallery-back-link').click();
  await expect(page.locator('#landing-screen')).toBeVisible();
  await expect(page.locator('#btn-resume-game')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.dataset.cardTheme)).toBe('watercolor');
});

test('opening Card gallery from Settings during a game stays in-app and returns to the game', async ({
  page,
}) => {
  await startSolo(page);
  await page.evaluate(() => {
    window.__inAppMarker = true;
  });

  await page.locator('#btn-settings').click();
  await page.locator('[data-action="open-gallery"]').click();
  await expect(page.locator('#gallery-screen')).toBeVisible();
  await expect(page.locator('#gallery-back-link')).toContainText('Game');
  expect(page.url()).not.toContain('from=');
  await expect(page.locator('#gallery-screen .gal-rail .gal-pill').first()).toHaveCSS(
    'touch-action',
    'pan-x pan-y'
  );
  await expect(page.locator('#gallery-screen .gal-card').first()).toHaveCSS('touch-action', 'pan-y');

  await page.locator('#gallery-screen .gal-card').first().click();
  await expect(page.locator('#card-lightbox')).toBeVisible();
  await page.locator('[data-action="set-lightbox-raw"][data-value="1"]').click();
  await expect(page.locator('#card-lightbox .card-lightbox__index')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#card-lightbox')).toHaveCount(0);

  await page.locator('#gallery-back-link').click();
  await expect(page.locator('button.hand-card').first()).toBeVisible();
  expect(await page.evaluate(() => window.__inAppMarker)).toBe(true);
});

