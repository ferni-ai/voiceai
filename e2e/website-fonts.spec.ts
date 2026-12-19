/**
 * ferni.ai serves its own fonts: no request goes to Google, the brand faces
 * load, and the swap from the fallback doesn't move the page.
 *
 * The site loaded Inter and Plus Jakarta Sans from fonts.googleapis.com, with a
 * hard-coded gstatic preload that broke whenever Google bumped the version.
 *
 * Needs a built site: cd apps/website/ferni-website && npm run build
 */

import { expect, test } from '@playwright/test';

import { keepOffProdApi, serveBuiltSite, type BuiltSite } from './built-site-server';

const PORT = 8775;
const SITE = `http://127.0.0.1:${PORT}`;
const PAGES = ['/', '/about/', '/privacy/', '/blog/', '/developers/'];

let site: BuiltSite | undefined;

test.describe('ferni.ai fonts', () => {
  test.beforeAll(async () => {
    site = await serveBuiltSite(PORT);
  });

  test.afterAll(() => {
    site?.stop();
  });

  test('no page asks Google for fonts, and the brand faces load', async ({ context, page }) => {
    await keepOffProdApi(context);
    const google: string[] = [];
    context.on('request', (request) => {
      if (/fonts\.(googleapis|gstatic)\.com/.test(request.url())) google.push(request.url());
    });
    for (const path of PAGES) {
      await page.goto(`${SITE}${path}`, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
    }
    await page.goto(`${SITE}/`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    const loaded = await page.evaluate(() =>
      [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family)
    );

    expect(google).toEqual([]);
    expect(loaded).toEqual(expect.arrayContaining(['Inter', 'Plus Jakarta Sans']));
  });

  test('a slow font does not shift the home page', async ({ context, page }) => {
    await keepOffProdApi(context);
    await context.route(/\/fonts\/.*\.woff2$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 800));
      await route.continue();
    });
    await page.addInitScript(() => {
      (window as unknown as { cls: number }).cls = 0;
      new PerformanceObserver((list) => {
        const shifts = list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[];
        for (const shift of shifts) {
          if (!shift.hadRecentInput) (window as unknown as { cls: number }).cls += shift.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(`${SITE}/`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);

    const cls = await page.evaluate(() => (window as unknown as { cls: number }).cls);
    expect(cls).toBeLessThan(0.01);
  });
});
