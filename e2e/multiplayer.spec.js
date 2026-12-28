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
