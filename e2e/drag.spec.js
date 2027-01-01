import { test, expect, startPassAndPlay, readSave, eventTypes } from './helpers.js';

const center = async (locator) => {
  const box = await locator.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** Real touches, because the page treats them differently from a mouse. */
async function touchscreen(page) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type, points) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ ...p, id: 1 })) });
  return {
    down: (p) => send('touchStart', [p]),
    async move(from, to, steps = 6) {
      for (let i = 1; i <= steps; i++) {
        const at = (k) => from[k] + ((to[k] - from[k]) * i) / steps;
        await send('touchMove', [{ x: at('x'), y: at('y') }]);
      }
    },
    up: () => send('touchEnd', []),
    cancel: () => send('touchCancel', []),
  };
}

async function firstCard(page) {
  const { players } = await readSave(page);
  const card = players[0].hand[0];
  return { ...card, el: page.locator(`#hand-card-${card.id}`) };
}

/** Where everything except the lifted card is. */
const layout = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll(
      '.app-shell :is(.hand-card:not(.hand-card--dragged), .expedition-col, .discard-slot, .discard-empty, .lane-header, .turn-bar, .turn-bar *)'
    )].map((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return [el.id || el.className, x, y, width, height].join(' ');
    })
  );

test.describe('on a phone', () => {
  test.use({ viewport: { width: 393, height: 852 }, hasTouch: true, isMobile: true });

  test('a card can be dragged to its column or discard pile', async ({ page }) => {
    await startPassAndPlay(page);
    const touch = await touchscreen(page);
    const card = await firstCard(page);
    const from = await center(card.el);

    const column = page.locator(`#player-exp-${card.suit}`);
    await touch.down(from);
    await touch.move(from, await center(column));
    await expect(column).toHaveClass(/drop-hover/);
    await touch.up();
    await expect(page.locator('button.hand-card')).toHaveCount(7);
    await expect(column.locator('.exp-chip')).toHaveCount(1);
    await expect(page.locator('.hand-card--ghost')).toHaveCount(0);
    expect((await readSave(page)).lastBoardMove.destination).toBe('expedition');

    await page.locator('#btn-undo').tap();
    const again = await center(card.el);
    await touch.down(again);
    await touch.move(again, await center(page.locator(`#discard-${card.suit}`)));
    await touch.up();
    await expect(page.locator('button.hand-card')).toHaveCount(7);
    expect((await readSave(page)).lastBoardMove.destination).toBe('discard');
  });

  test('a drop anywhere else puts the card back, and nothing moves meanwhile', async ({ page }) => {
    await startPassAndPlay(page);
    const touch = await touchscreen(page);
    const card = await firstCard(page);
    const from = await center(card.el);
    const other = await center(page.locator(`.expedition-col--player:not(.suit--${card.suit})`).first());
    const still = async () => (await layout(page)).filter((l) => !l.startsWith(`hand-card-${card.id} `));
    const before = await still();

    for (const end of ['up', 'cancel']) {
      await touch.down(from);
      await touch.move(from, other);
      await expect(page.locator('.hand-card--ghost')).toHaveCount(1);
      expect(await still()).toEqual(before);
      await touch[end]();
      await expect(page.locator('.hand-card--ghost, .hand-card--dragged')).toHaveCount(0);
      await expect(page.locator('button.hand-card')).toHaveCount(8);
      await expect(page.locator('.expedition-col--playable, .discard-slot--target')).toHaveCount(0);
    }
    expect(await eventTypes(page)).toEqual([]);

    // Tapping still works
    await card.el.tap();
    await expect(card.el).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#btn-quick-discard').tap();
    await expect(page.locator('button.hand-card')).toHaveCount(7);
  });
});

test('a mouse can drag a card, and Escape or dropping it back leaves it unselected', async ({ page }) => {
  await startPassAndPlay(page);
  const card = await firstCard(page);
  const from = await center(card.el);
  const to = await center(page.locator(`#discard-${card.suit}`));
  const ghost = page.locator('.hand-card--ghost');

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.keyboard.press('Escape');
  await expect(ghost).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator('button.hand-card')).toHaveCount(8);

  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.move(from.x, from.y, { steps: 4 });
  await page.mouse.up();
  await expect(ghost).toHaveCount(0);
  await expect(card.el).toHaveAttribute('aria-pressed', 'false');

  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('button.hand-card')).toHaveCount(7);
  await expect(page.locator('#btn-undo')).toBeVisible();
});
