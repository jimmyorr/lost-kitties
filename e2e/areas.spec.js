import { readFileSync } from 'node:fs';
import { test, expect, readSave, startSolo } from './helpers.js';

const color = (locator) => locator.evaluate((el) => getComputedStyle(el).color);

test('choosing an area changes the beaches at once, and is remembered', async ({ page }) => {
  await page.goto('/');
  const names = page.locator('.fan-card__suit');
  await expect(names).toHaveText(['Lido', 'Tobay', 'Kismet', 'Mastic', 'Orient']);

  await page.locator('[data-action="open-settings"]').first().click();
  await page.locator('#opt-area-north').click();
  await expect(page.locator('#opt-area-north')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#opt-area-south')).toHaveAttribute('aria-pressed', 'false');
  await page.locator('#modal-settings [data-action="close-modal"]').click();

  const north = ['Sands Point', 'Oyster Bay', 'Cold Spring', 'Caumsett', 'Northport'];
  await expect(names).toHaveText(north);
  await page.reload();
  await expect(names).toHaveText(north);
});

test('switching area mid-game keeps the game, and each row keeps its own colors', async ({ page }) => {
  await startSolo(page);
  const before = await readSave(page);
  await page.locator('#btn-menu').click();
  await page.locator('#btn-settings').click();
  const whale = page.locator('#opt-area-north .suit--tuxedo');
  const kismet = page.locator('#opt-area-south .suit--tuxedo');
  const colors = [await color(whale), await color(kismet)];
  expect(colors[0]).not.toBe(colors[1]);

  await page.locator('#opt-area-north').click();
  expect([await color(whale), await color(kismet)]).toEqual(colors);
  await page.locator('#modal-settings [data-action="close-modal"]').click();
  await expect(page.locator('#player-exp-ragdoll .lane-name')).toHaveText('Northport');
  await page.reload();
  await expect(page.locator('#player-exp-ragdoll .lane-name')).toHaveText('Northport');
  expect((await readSave(page)).players).toEqual(before.players);
});

test('two-word names fit the start screen cards on a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(() => localStorage.setItem('lost-kitties-prefs-v1', '{"area":"north"}'));
  await page.goto('/');
  await expect(page.locator('.fan-card__suit').first()).toHaveText('Sands Point');
  // A wide font, where the machine has it: phones and browsers use their own system font.
  await page.addStyleTag({ content: '* { font-family: "DejaVu Sans", sans-serif !important; }' });
  const overflow = await page
    .locator('.fan-card')
    .evaluateAll((cards) => cards.filter((c) => c.scrollWidth > c.clientWidth).length);
  expect(overflow).toBe(0);
});

test('Settings shows the version from package.json', async ({ page }) => {
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
  await page.goto('/');
  await page.locator('#btn-settings').click();
  await expect(page.locator('#modal-settings .app-version')).toHaveText(`Sandbar v${version}`);
});
