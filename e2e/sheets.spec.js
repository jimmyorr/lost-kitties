import { test, expect } from './helpers.js';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

async function swipe(page, from, to, { steps = 6, stepMs = 16 } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const at = (t) => ({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at(0)] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [at(i / steps)] });
    await page.waitForTimeout(stepMs);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function openRules(page) {
  await page.goto('/');
  await page.locator('#btn-landing-rules').tap();
  const card = page.locator('#modal-rules .modal-card');
  await card.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  return card.boundingBox();
}

test('a dialog sits at the bottom of the screen and closes when pulled down', async ({ page }) => {
  const box = await openRules(page);
  expect(Math.round(box.y + box.height)).toBe(844);
  expect(box.width).toBe(390);

  await swipe(page, { x: 195, y: box.y + 20 }, { x: 195, y: box.y + 220 });
  await expect(page.locator('#modal-rules')).toHaveCount(0);
  await expect(page.locator('.sheet-ghost')).toHaveCount(0);
});

test('a short, slow pull leaves the dialog open', async ({ page }) => {
  const box = await openRules(page);
  await swipe(page, { x: 195, y: box.y + 20 }, { x: 195, y: box.y + 70 }, { steps: 8, stepMs: 50 });
  await expect(page.locator('#modal-rules')).toHaveCount(1);
  await expect
    .poll(async () => (await page.locator('#modal-rules .modal-card').boundingBox()).y)
    .toBe(box.y);
});

test('a pull that starts on a button does not press it', async ({ page }) => {
  await page.goto('/');
  await page.locator('[data-action="open-settings"]').first().tap();
  const dark = page.locator('#modal-settings [data-action="set-theme"][data-value="dark"]');
  await page
    .locator('#modal-settings .modal-card')
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const box = await dark.boundingBox();
  const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await swipe(page, start, { x: start.x, y: start.y + 200 });
  await expect(page.locator('#modal-settings')).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveClass(/dark-mode/);
});

test('swiping in from the left edge leaves the gallery', async ({ page }) => {
  await page.goto('/');
  await page.locator('#link-landing-gallery').tap();
  await expect(page.locator('#gallery-screen')).toBeVisible();
  await page.waitForTimeout(400);
  await swipe(page, { x: 200, y: 500 }, { x: 350, y: 500 });
  await expect(page.locator('#gallery-screen')).toBeVisible();
  await swipe(page, { x: 8, y: 500 }, { x: 200, y: 500 });
  await expect(page.locator('#gallery-screen')).toHaveCount(0);
  await expect(page.locator('#btn-start-match')).toBeVisible();
});
