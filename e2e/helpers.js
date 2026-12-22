import { test as base, expect } from '@playwright/test';

const SAVE_KEY = 'lost-kitties-save-v2';

/** Fails any test in which the page throws. */
export const test = base.extend({
  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await use(page);
    expect(errors).toEqual([]);
  },
});

export { expect };

export async function startSolo(page) {
  await page.goto('/');
  await page.locator('#btn-start-match').click();
}

export async function startPassAndPlay(page) {
  await page.goto('/');
  await page.locator('#opt-mode-pnp').click();
  await page.locator('#btn-start-match').click();
  await page.locator('#btn-reveal-hand').click();
}

export function readSave(page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key)), SAVE_KEY);
}

export async function writeSave(page, save) {
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), [
    SAVE_KEY,
    JSON.stringify(save),
  ]);
  await page.reload();
}

export async function eventTypes(page) {
  return (await readSave(page)).roundEvents.map((event) => event.type);
}

/** Move all but one deck card onto the discard piles, so the next deck draw ends the round. */
export function nearRoundEnd(save) {
  const discards = structuredClone(save.discards);
  for (const card of save.deck.slice(1)) discards[card.suit].push(card);
  return { ...save, deck: save.deck.slice(0, 1), discards };
}
