import { test as base, expect } from './helpers.js';
import { startLocalMpServer } from './mp-test-server.js';

const test = base.extend({
  mpServer: async ({}, use) => {
    const server = await startLocalMpServer();
    await use(server);
    await server.close();
  },
});

test('two players create, join, play with pre-draw undo, and reconnect in an online room', async ({
  browser,
  mpServer,
}) => {
  const ctxA = await browser.newContext();
  const ctxB = await browser.newContext();
  const pageA = await ctxA.newPage();
  const pageB = await ctxB.newPage();

  const errors = [];
  pageA.on('pageerror', (e) => errors.push(`A: ${e.message}`));
  pageB.on('pageerror', (e) => errors.push(`B: ${e.message}`));

  try {
    // Player A creates a 1-round online room
    await pageA.goto(`/?server=${encodeURIComponent(mpServer.url)}`);
    await pageA.locator('#opt-mode-online').click();
    await pageA.locator('#input-online-name').fill('Miso');
    await pageA.locator('[data-action="setup-rounds"][data-value="1"]').click();
    await pageA.locator('#btn-create-room').click();

    await expect(pageA.locator('#lobby-screen')).toBeVisible();
    const roomHeading = await pageA.locator('#mp-room-code').textContent();
    const code = roomHeading.replace(/^Room\s+/i, '').trim();
    expect(code).toMatch(/^[A-Z0-9]{4}$/);
    await expect(pageA.locator('#btn-mp-start')).toBeDisabled();

    // Player B joins via invite link
    await pageB.goto(`/?room=${code}&server=${encodeURIComponent(mpServer.url)}`);
    await expect(pageB.locator('#lobby-screen')).toBeVisible();
    await pageB.locator('#input-lobby-name').fill('Nori');
    await pageB.locator('#input-lobby-name').press('Enter');

    await expect(pageA.locator('.seat-row').nth(1)).toContainText('Nori');
    await expect(pageA.locator('#btn-mp-start')).toBeEnabled();

    // Host starts the match -> both enter the game board
    await pageA.locator('#btn-mp-start').click();
    await expect(pageA.locator('button.hand-card')).toHaveCount(8);
    await expect(pageB.locator('button.hand-card')).toHaveCount(8);

    // Player A plays card 1, then undoes before drawing!
    await pageA.locator('button.hand-card').first().click();
    await pageA.locator('#btn-quick-play').click();
    await expect(pageA.locator('#btn-undo')).toBeVisible();
    await expect(pageA.locator('button.hand-card')).toHaveCount(7);

    // Player B should NOT see an Undo button during Player A's draw phase
    await expect(pageB.locator('#btn-undo')).toHaveCount(0);

    await pageA.locator('#btn-undo').click();
    await expect(pageA.locator('#btn-undo')).toHaveCount(0);
    await expect(pageA.locator('button.hand-card')).toHaveCount(8);

    // Now Player A discards and draws from deck -> turn passes to Player B
    await pageA.locator('#btn-quick-discard').click();
    await pageA.locator('#btn-draw-deck').click();

    await expect(pageA.locator('#turn-prompt')).toContainText('Waiting for Nori');
    await expect(pageB.locator('button.hand-card').first()).not.toHaveAttribute(
      'aria-disabled',
      'true'
    );

    // Player B reloads mid-game and automatically reclaims their seat!
    await pageB.reload();
    await expect(pageB.locator('button.hand-card')).toHaveCount(8);
    await pageB.locator('button.hand-card').first().click();
    await pageB.locator('#btn-quick-discard').click();
    await pageB.locator('#btn-draw-deck').click();

    // Turn is back to Player A
    await expect(pageA.locator('button.hand-card').first()).not.toHaveAttribute(
      'aria-disabled',
      'true'
    );
  } finally {
    await ctxA.close();
    await ctxB.close();
  }

  expect(errors).toEqual([]);
});

test.describe('online room', () => {
  let ctxA, ctxB, pageA, pageB, code;

  test.beforeEach(async ({ browser, mpServer }) => {
    ctxA = await browser.newContext();
    ctxB = await browser.newContext();
    pageA = await ctxA.newPage();
    pageB = await ctxB.newPage();
    const server = `server=${encodeURIComponent(mpServer.url)}`;

    await pageA.goto(`/?${server}`);
    await pageA.locator('#opt-mode-online').click();
    await pageA.locator('#btn-create-room').click();
    code = (await pageA.locator('#mp-room-code').textContent()).replace(/^Room\s+/i, '').trim();
    await pageB.goto(`/?room=${code}&${server}`);
    await pageA.locator('#btn-mp-start').click();
    await expect(pageA.locator('button.hand-card')).toHaveCount(8);
    await expect(pageB.locator('button.hand-card')).toHaveCount(8);
  });

  test.afterEach(async () => {
    await ctxA?.close();
    await ctxB?.close();
  });

  async function discard(page) {
    await page.locator('button.hand-card:not([aria-disabled])').first().click();
    await page.locator('#btn-quick-discard').click();
    await expect(page.locator('#btn-draw-deck')).toBeEnabled();
  }

  test('leaving from the menu asks first, then returns home', async () => {
    await pageA.locator('#btn-menu').click();
    await pageA.locator('#btn-leave').click();
    await expect(pageA.locator('#modal-confirm-leave')).toBeVisible();
    await pageA.locator('#btn-confirm-leave').click();
    await expect(pageA.locator('#landing-screen')).toBeVisible();
  });

  test('forfeiting out of turn ends the match for both, even with a dialog open', async () => {
    await pageA.locator('#btn-menu').click();
    await pageA.locator('#btn-forfeit').click();
    await pageB.locator('#btn-menu').click();
    await pageB.locator('#btn-forfeit').click();
    await pageB.locator('#btn-confirm-forfeit').click();
    for (const page of [pageA, pageB]) {
      await expect(page.locator('#modal-summary .modal-subtitle')).toHaveText(
        'Player 2 forfeited, so Player 1 wins'
      );
      await expect(page.locator('#modal-confirm-forfeit')).toHaveCount(0);
    }
    await pageB.locator('#btn-leave-online-summary').click();
    await expect(pageB.locator('#landing-screen')).toBeVisible();
  });

  test('a dragged card waits for the server, and goes back if the turn ends mid-drag', async () => {
    const drag = async (page, drop) => {
      const card = page.locator('button.hand-card:not([aria-disabled])').first();
      const suit = (await card.getAttribute('class')).match(/suit--(\w+)/)[1];
      await card.hover();
      await page.mouse.down();
      const pile = await page.locator(`#discard-${suit}`).boundingBox();
      await page.mouse.move(pile.x + pile.width / 2, pile.y + pile.height / 2, { steps: 4 });
      await expect(page.locator(`#discard-${suit}`)).toHaveClass(/drop-hover/);
      if (drop) await page.mouse.up();
    };
    const lifted = '.hand-card--ghost, .hand-card--dragged';

    await drag(pageA, true);
    await expect(pageA.locator('button.hand-card')).toHaveCount(7);
    await expect(pageA.locator(lifted)).toHaveCount(0);
    await pageA.locator('#btn-draw-deck').click();

    await expect(pageB.locator('button.hand-card:not([aria-disabled])')).toHaveCount(8);
    await drag(pageB, false);
    await pageA.locator('#btn-menu').click();
    await pageA.locator('#btn-forfeit').click();
    await pageA.locator('#btn-confirm-forfeit').click();
    await expect(pageB.locator('#modal-summary')).toBeVisible();
    await expect(pageB.locator(lifted)).toHaveCount(0);
    await pageB.mouse.up();
    await expect(pageB.locator('#modal-summary')).toBeVisible();
  });

  test('a double click on the deck draws once without an error', async () => {
    await discard(pageA);
    await pageA.locator('#btn-draw-deck').evaluate((deck) => {
      deck.click();
      deck.click();
    });
    await expect(pageA.locator('#turn-prompt')).toContainText('Waiting for');
    await discard(pageB);
    await expect(pageA.locator('.net-banner--error')).toHaveCount(0);
    await expect(pageA.locator('#deck-count')).toHaveText('43');
  });

  test('a player who drops off the score screen sees the scores when they return', async ({
    mpServer,
  }) => {
    test.setTimeout(60_000);
    // Leave one card in the deck, so that the next draw ends the round.
    await mpServer.editRoom(code, (room) => {
      for (const card of room.state.deck.splice(1)) room.state.discards[card.suit].push(card);
    });
    await discard(pageA);
    await pageA.locator('#btn-draw-deck').click();
    await expect(pageB.locator('#modal-summary')).toBeVisible();

    const url = pageB.url();
    await pageA.locator('#btn-next-round').click();
    await pageB.goto('about:blank');
    await expect(pageA.locator('#round-indicator')).toHaveText('R2/3');

    await pageB.goto(url);
    await expect(pageB.locator('#round-indicator')).toHaveText('R2/3');
    await expect(pageB.locator('#summary-title')).toHaveText('Round 1');
    await pageB.locator('#btn-dismiss-scores').click();
    await expect(pageB.locator('#modal-summary')).toHaveCount(0);

    // Neither player sees them again.
    await pageB.reload();
    await expect(pageB.locator('button.hand-card')).toHaveCount(8);
    await expect(pageB.locator('#modal-summary')).toHaveCount(0);
    await expect(pageA.locator('#modal-summary')).toHaveCount(0);
  });

  test('a player who drops off the final scores sees them after a rematch starts', async ({
    mpServer,
  }) => {
    await mpServer.editRoom(code, (room) => {
      room.state.totalRounds = 1;
      for (const card of room.state.deck.splice(1)) room.state.discards[card.suit].push(card);
    });
    await discard(pageA);
    await pageA.locator('#btn-draw-deck').click();
    await expect(pageB.locator('#summary-title')).toHaveText('Match over');

    await ctxB.setOffline(true);
    await pageB.evaluate(() => window.dispatchEvent(new Event('offline')));
    await pageA.locator('#btn-play-again').click();
    await expect(pageA.locator('#modal-summary')).toHaveCount(0);

    await ctxB.setOffline(false);
    await pageB.evaluate(() => window.dispatchEvent(new Event('online')));
    await pageB.locator('#btn-dismiss-scores').click();
    await expect(pageB.locator('#modal-summary')).toHaveCount(0);
    await expect(pageB.locator('button.hand-card')).toHaveCount(8);
  });
});
