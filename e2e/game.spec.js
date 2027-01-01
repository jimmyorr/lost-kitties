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

test('start screen choices are kept as soon as they are tapped', async ({ page }) => {
  const active = (locator) => expect(locator).toHaveClass(/seg-btn--active/);
  const oneRound = page.locator('[data-action="setup-rounds"][data-value="1"]');

  // Without starting a match
  await page.goto('/');
  await page.locator('#opt-difficulty-hard').click();
  await oneRound.click();
  await page.reload();
  await active(page.locator('#opt-difficulty-hard'));
  await active(oneRound);

  // With a match in progress whose own setup differs
  await page.locator('#btn-start-match').click();
  await page.locator('#btn-menu').click();
  await page.locator('#btn-leave').click();
  await page.locator('#opt-difficulty-easy').click();
  await page.locator('#opt-mode-online').click();
  await page.reload();
  await active(page.locator('#opt-mode-online'));
  await active(oneRound);
  await page.locator('#opt-mode-ai').click();
  await active(page.locator('#opt-difficulty-easy'));

  // Resuming and coming back doesn't reset them either
  await page.locator('#btn-resume-game').click();
  await page.locator('#btn-menu').click();
  await page.locator('#btn-leave').click();
  await active(page.locator('#opt-difficulty-easy'));
});

test('a started match survives a reload and can be resumed from the landing screen', async ({ page }) => {
  await startPassAndPlay(page);
  const before = await readSave(page);
  await page.reload();
  await expect(page.locator('#landing-screen')).toHaveCount(0);
  expect(await readSave(page)).toEqual(before);

  await page.locator('#btn-menu').click();
  await page.locator('#btn-leave').click();
  await expect(page.locator('#landing-screen')).toBeVisible();
  await expect(page.locator('#btn-resume-game')).toBeVisible();
  // Reopening the app keeps a match you left waiting on the start screen
  for (let i = 0; i < 2; i += 1) {
    await page.reload();
    await expect(page.locator('#landing-screen')).toBeVisible();
    await expect(page.locator('#btn-resume-game')).toBeVisible();
  }
  await page.locator('#btn-resume-game').click();
  await expect(page.locator('#landing-screen')).toHaveCount(0);
  expect(await readSave(page)).toEqual(before);
  await page.reload();
  await expect(page.locator('.hand-card').first()).toBeVisible();
  await expect(page.locator('#landing-screen')).toHaveCount(0);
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

  test('holding a card only selects it when released', async ({ page }) => {
    await page.goto('/');
    await page.locator('#btn-start-match').tap();
    const card = page.locator('button.hand-card').first();
    const box = await card.boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const touchPoints = [{ x: box.x + box.width / 2, y: box.y + box.height / 2 }];

    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
    await page.waitForTimeout(700);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(card).toHaveAttribute('aria-pressed', 'false');
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(card).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.locator('#btn-quick-play').tap();
    await expect(page.locator('#btn-draw-deck')).toBeEnabled();
  });

  test('the home screen scrolls from its cards, which do nothing on a tap', async ({ page }) => {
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

    await shell.evaluate((el) => el.scrollTo(0, 0));
    await card.tap();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(shell).toBeVisible();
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

  test("the AI's deck draw is noted without naming the card", async ({ page }) => {
    await startSolo(page);
    await page.locator('button.hand-card').first().tap();
    await page.locator('#btn-quick-discard').tap();
    await page.locator('#btn-quick-draw').tap();
    await expect.poll(async () => (await readSave(page)).turnNumber).toBe(3);

    const save = await readSave(page);
    const [move, draw] = save.roundEvents.splice(-2);
    save.roundEvents.push(
      { ...move, type: 'discard', cardType: 'number', value: 10 },
      { player: draw.player, type: 'draw-deck' }
    );
    await writeSave(page, save);

    const prompt = page.locator('#turn-prompt');
    const name = prompt.locator('.turn-prompt__name');
    await expect(prompt).toHaveText(/^\s*AI\s+discarded\s+\w+ 10, drew from deck\s*$/);
    for (const width of [393, 320]) {
      await page.setViewportSize({ width, height: 700 });
      expect(await name.evaluate((el) => el.clientWidth > 0 && el.scrollWidth <= el.clientWidth)).toBe(true);
      expect(await prompt.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  });

  test('Play shows the column score before and after', async ({ page }) => {
    await startSolo(page);
    await page.locator('button.hand-card:not(.hand-card--wager)').first().tap();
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

test('a match saved with a rank-sorted hand reopens sorted by suit', async ({ page }) => {
  await startPassAndPlay(page);
  const save = await readSave(page);
  const bySuit = save.players[0].hand.map((card) => card.id);
  save.players[0].hand.reverse();
  await page.evaluate(() =>
    localStorage.setItem('lost-kitties-prefs-v1', JSON.stringify({ sortBy: 'value' }))
  );
  await writeSave(page, save);

  const shown = await page
    .locator('button.hand-card')
    .evaluateAll((cards) => cards.map((card) => card.dataset.cardId));
  expect(shown).toEqual(bySuit);
});

test('the menu opens Rules, and closing Rules returns to the game', async ({ page }) => {
  await startSolo(page);
  await page.locator('#btn-menu').click();
  await page.locator('#btn-rules').click();
  await expect(page.locator('#modal-menu')).toHaveCount(0);
  await page.locator('#modal-rules [data-action="close-modal"]').click();
  await expect(page.locator('.dialog-layer [role="dialog"]')).toHaveCount(0);
  await expect(page.locator('button.hand-card')).toHaveCount(8);
});

test('forfeiting asks first, ends the match as a loss, and leaves nothing to resume', async ({ page }) => {
  await startSolo(page);
  await page.locator('#btn-menu').click();
  await page.locator('#btn-forfeit').click();
  await page.locator('#modal-confirm-forfeit [data-action="close-modal"]').click();
  await expect(page.locator('#modal-summary')).toHaveCount(0);

  await page.locator('#btn-menu').click();
  await page.locator('#btn-forfeit').click();
  await page.locator('#btn-confirm-forfeit').click();
  const result = page.locator('#modal-summary .modal-subtitle');
  await expect(result).toContainText(/^You forfeited, so .+ wins$/);
  await page.locator('#btn-summary-menu').click();
  await expect(page.locator('#landing-screen')).toBeVisible();
  await expect(page.locator('#btn-resume-game')).toHaveCount(0);
});

test('a finished match does not come back when the game is reopened', async ({ page }) => {
  const expectFreshStart = async () => {
    await page.reload();
    await expect(page.locator('#btn-start-match')).toBeVisible();
    await expect(page.locator('#modal-summary')).toHaveCount(0);
    await expect(page.locator('#btn-resume-game')).toHaveCount(0);
  };
  await startPassAndPlay(page);
  await writeSave(page, { ...nearRoundEnd(await readSave(page)), totalRounds: 1 });
  await page.locator('button.hand-card').first().click();
  await page.locator('#btn-quick-discard').click();
  await page.locator('#btn-draw-deck').click();
  await expect(page.locator('#summary-title')).toHaveText('Match over');
  await expectFreshStart();
  await expectFreshStart();

  await page.locator('#btn-start-match').click();
  await page.locator('#btn-reveal-hand').click();
  await expect(page.locator('button.hand-card').first()).toBeVisible();
});

test('in pass and play, the player whose turn it is forfeits', async ({ page }) => {
  await startPassAndPlay(page);
  await page.locator('button.hand-card').first().click();
  await page.locator('#btn-quick-discard').click();
  await page.locator('#btn-draw-deck').click();
  await page.locator('#btn-reveal-hand').click();
  await page.locator('#btn-menu').click();
  await page.locator('#btn-forfeit').click();
  await expect(page.locator('#forfeit-title')).toHaveText('Player 2, forfeit the match?');
  await page.locator('#btn-confirm-forfeit').click();
  await expect(page.locator('#modal-summary .modal-subtitle')).toHaveText(
    'Player 2 forfeited, so Player 1 wins'
  );
});

test('the menu has a close button on the website, which the iPhone app hides', async ({ page }) => {
  await startSolo(page);
  await page.locator('#btn-menu').click();
  await page.getByRole('button', { name: 'Close menu' }).click();
  await expect(page.locator('#modal-menu')).toHaveCount(0);

  await page.setViewportSize({ width: 393, height: 852 });
  await page.locator('#btn-menu').click();
  const close = page.locator('#btn-close-menu');
  expect((await close.boundingBox()).width).toBe(32);
  await page.evaluate(() => document.documentElement.classList.add('native-app'));
  expect((await close.boundingBox()).width).toBe(1);
});

test('the keyboard leaves the room code box in view', async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto('/');
  await page.locator('#opt-mode-online').click();
  const code = page.locator('#input-room-code');
  await code.focus();
  // The iOS app shortens the page by the keyboard's height.
  await page.setViewportSize({ width: 393, height: 516 });
  await expect(code).toBeFocused();
  await expect(code).toBeInViewport({ ratio: 1 });
});
