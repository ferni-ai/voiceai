/**
 * The ferni.ai homepage holds still: the 2am band changes its thought without
 * moving the page and can be paused, and the hero tagline is the same at any hour.
 *
 * Two rotators used to rewrite the band (heights varied by ~53px every 12s,
 * with no way to stop it), and three scripts swapped the tagline by the hour.
 *
 * Needs a built site: cd apps/website/ferni-website && npm run build
 */

import { expect, test, type Page } from '@playwright/test';

import { keepOffProdApi, serveBuiltSite, type BuiltSite } from './built-site-server';

const PORT = 8772;
const SITE = `http://127.0.0.1:${PORT}`;
const TAGLINE = 'A friend who actually listens.';

let site: BuiltSite | undefined;

const bandHeight = (page: Page): Promise<number> =>
  page.evaluate(() =>
    Math.round(document.querySelector('#two-am')!.getBoundingClientRect().height)
  );
const thought = (page: Page): Promise<string> => page.locator('.two-am__quote').innerText();

test.describe('ferni.ai calm homepage', () => {
  test.beforeAll(async () => {
    site = await serveBuiltSite(PORT);
  });

  test.afterAll(() => {
    site?.stop();
  });

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1280, height: 900 },
  ]) {
    test(`the 2am band changes its thought without changing height (${viewport.width}px)`, async ({
      context,
      page,
    }) => {
      await keepOffProdApi(context);
      await page.setViewportSize(viewport);
      await page.clock.install();
      await page.goto(`${SITE}/`, { waitUntil: 'load' });
      await page.clock.runFor(2000);

      const heights = new Set<number>();
      const thoughts = new Set<string>();
      for (let i = 0; i < 6; i++) {
        heights.add(await bandHeight(page));
        thoughts.add(await thought(page));
        await page.clock.runFor(12_000);
      }

      expect(thoughts.size).toBeGreaterThan(2);
      expect([...heights]).toHaveLength(1);
    });
  }

  test('a visible button pauses the changing thought', async ({ context, page }) => {
    await keepOffProdApi(context);
    await page.clock.install();
    await page.goto(`${SITE}/`, { waitUntil: 'load' });
    await page.clock.runFor(2000);

    const pause = page.locator('.two-am__pause');
    await pause.scrollIntoViewIfNeeded();
    await expect(pause).toBeVisible();
    await pause.click();
    await expect(pause).toHaveAttribute('aria-pressed', 'true');
    // Label in name: the visible word is still in the accessible name.
    await expect(pause).toHaveText('Pause');
    await expect(pause).toHaveAccessibleName(/^Pause\b/);

    const held = await thought(page);
    await page.clock.runFor(40_000);
    expect(await thought(page)).toBe(held);
  });

  for (const hour of [3, 15]) {
    test(`the hero tagline is the brand line at ${hour}:00`, async ({ context, page }) => {
      await keepOffProdApi(context);
      await page.clock.install({ time: new Date(2026, 11, 16, hour, 0, 0) });
      await page.goto(`${SITE}/`, { waitUntil: 'load' });
      await page.clock.runFor(5000);

      await expect(page.locator('.hero__tagline')).toHaveText(TAGLINE);
    });
  }
});
