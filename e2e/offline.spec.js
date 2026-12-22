import { test, expect, startSolo } from './helpers.js';

const countCachedArt = (page) =>
  page.evaluate(async () => {
    let count = 0;
    for (const name of await caches.keys()) {
      const requests = await (await caches.open(name)).keys();
      count += requests.filter((request) => request.url.includes('/themes/watercolor/')).length;
    }
    return count;
  });

test('the whole selected deck is available offline', async ({ page, context }) => {
  await startSolo(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  expect(await countCachedArt(page)).toBe(0);

  await page.locator('#btn-settings').click();
  await page.locator('#opt-card-theme-watercolor').click();
  // 5 breeds × 10 faces, plus portrait and square card backs
  await expect.poll(() => countCachedArt(page), { timeout: 15_000 }).toBe(52);

  await context.setOffline(true);
  await page.reload();
  const images = page.locator('button.hand-card img');
  await expect(images).toHaveCount(8);
  await expect
    .poll(() => images.evaluateAll((all) => all.filter((img) => img.naturalWidth > 0).length))
    .toBe(8);
});
