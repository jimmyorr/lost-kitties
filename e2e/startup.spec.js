import { test as base, expect } from './helpers.js';
import { startFlakyServer } from './flaky-server.js';

const test = base.extend({
  server: async ({}, use) => {
    const server = await startFlakyServer();
    await use(server);
    await server.close();
  },
});

// Several tests wait out a timeout, so let them overlap. Each has its own server.
test.describe.configure({ mode: 'parallel' });

const isAsset = (path) => path.startsWith('/assets/');
const isScript = (path) => /^\/assets\/main-.*\.js$/.test(path);
const isStyle = (path) => /^\/assets\/main-.*\.css$/.test(path);

const open = (page, server) => page.goto(server.url, { waitUntil: 'commit' });

async function expectPlayable(page) {
  await expect(page.locator('#btn-start-match')).toBeVisible();
  await expect(page.locator('#boot')).toBeHidden();
  // Styled, not just rendered
  await expect(page.locator('body')).toHaveCSS('margin', '0px');
}

async function expectVersion(page, version) {
  await expectPlayable(page);
  expect(await page.evaluate(() => document.documentElement.dataset.version ?? '1')).toBe(version);
}

/** Visit once on a good connection, so that the game is saved for later. */
async function visitAndSave(page, server) {
  await open(page, server);
  await expectPlayable(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
}

test.describe('returning player', () => {
  for (const fault of ['drop', 'stall', 'error']) {
    test(`opens the saved game when every request hits: ${fault}`, async ({ page, server }) => {
      await visitAndSave(page, server);
      server.setFault(fault);
      await open(page, server);
      await expectPlayable(page);
    });
  }

  test('gets a new version right away on a good connection', async ({ page, server }) => {
    await visitAndSave(page, server);
    server.deploy();
    await open(page, server);
    await expectVersion(page, '2');
    server.setFault('drop');
    await open(page, server);
    await expectVersion(page, '2');
  });

  for (const fault of ['drop', 'stall', 'error', 'cut']) {
    test(`keeps the old version when a new one hits: ${fault}`, async ({ page, server }) => {
      await visitAndSave(page, server);
      server.deploy();
      server.setFault((path) => (isAsset(path) ? fault : null));
      await open(page, server);
      await expectVersion(page, '1');

      server.setFault('drop');
      await open(page, server);
      await expectVersion(page, '1');

      server.setFault(null);
      await open(page, server);
      await expectVersion(page, '2');
    });
  }

  test('notifies an open app when a new version is deployed and reloads into it', async ({
    page,
    server,
  }) => {
    await visitAndSave(page, server);
    server.deploy();
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    const toast = page.locator('.pwa-update');
    await expect(toast).toBeVisible();
    await expect(toast).toContainText('Update ready');
    await toast.getByRole('button', { name: 'Reload' }).click();
    await expectVersion(page, '2');
  });

  test('does not show an update prompt if the new version fails to download', async ({
    page,
    server,
  }) => {
    await visitAndSave(page, server);
    server.deploy();
    server.setFault((path) => (isAsset(path) ? 'cut' : null));
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(800);
    await expect(page.locator('.pwa-update')).toHaveCount(0);

    server.setFault('drop');
    await open(page, server);
    await expectVersion(page, '1');
  });
});

test.describe('first visit', () => {
  for (const [name, matches] of [
    ['script', isScript],
    ['stylesheet', isStyle],
  ]) {
    test(`offers a retry when the ${name} fails`, async ({ page, server }) => {
      server.setFault((path) => (matches(path) ? 'drop' : null));
      await open(page, server);
      await expect(page.getByText("Lost Kitties couldn't load")).toBeVisible();
      server.setFault(null);
      await page.getByRole('button', { name: 'Retry' }).click();
      await expectPlayable(page);
    });

    test(`shows a loading message, then a retry, when the ${name} stalls`, async ({ page, server }) => {
      server.setFault((path) => (matches(path) ? 'stall' : null));
      await open(page, server);
      await expect(page.getByText('Loading Lost Kitties')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible({ timeout: 15_000 });
    });
  }

  for (const fault of ['drop', 'stall']) {
    test(`is saved for offline play when an icon hits: ${fault}`, async ({ page, server }) => {
      server.setFault((path) => (path === '/icon-512.png' ? fault : null));
      await open(page, server);
      await expect
        .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15_000 })
        .toBe(true);
      server.setFault('drop');
      await open(page, server);
      await expectPlayable(page);
    });
  }

  test('is saved for offline play while card art stalls', async ({ page, server }) => {
    await page.addInitScript(() => {
      localStorage.setItem('lost-kitties-prefs-v1', '{"cardTheme":"watercolor"}');
    });
    server.setFault((path) => (path.startsWith('/themes/') ? 'stall' : null));
    await open(page, server);
    await expect
      .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15_000 })
      .toBe(true);
    server.setFault('drop');
    await open(page, server);
    await expectPlayable(page);
  });

  test('does not count as saved until its scripts are', async ({ page, server }) => {
    // Let the page have its files, but not the service worker's own download of them.
    const seen = new Set();
    let dropped = 0;
    server.setFault((path) => {
      if (!isAsset(path)) return null;
      if (seen.has(path)) {
        dropped += 1;
        return 'drop';
      }
      seen.add(path);
      return null;
    });
    await open(page, server);
    await expectPlayable(page);
    await expect.poll(() => dropped).toBeGreaterThan(0);
    await expect
      .poll(() => page.evaluate(async () => Boolean(await navigator.serviceWorker.getRegistration())))
      .toBe(false);

    server.setFault(null);
    await visitAndSave(page, server);
    server.setFault('drop');
    await open(page, server);
    await expectPlayable(page);
  });
});
