/**
 * Built ferni.ai home page: motion never hides what a visitor needs.
 *
 * - With motion on, the hero's Start Free and Call Now buttons stay visible
 *   from first paint. hero-sequence.js used to hide them after paint and
 *   bring them back seconds later.
 *
 * Needs a built site: cd apps/website/ferni-website && npm run build
 */

import { expect, test } from '@playwright/test';

import { keepOffProdApi, serveBuiltSite, type BuiltSite } from './built-site-server';

const PORT = 8771;
const SITE = `http://127.0.0.1:${PORT}`;

let site: BuiltSite | undefined;

/** Opacity of an element as drawn: its own times every ancestor's. */
function drawnOpacity(selector: string): number {
  let el: Element | null = document.querySelector(selector);
  if (!el) return -1;
  let opacity = 1;
  while (el) {
    opacity *= parseFloat(getComputedStyle(el).opacity);
    el = el.parentElement;
  }
  return opacity;
}

test.describe('ferni.ai motion keeps content visible', () => {
  test.beforeAll(async () => {
    site = await serveBuiltSite(PORT);
  });

  test.afterAll(() => {
    site?.stop();
  });

  test('hero buttons stay visible through the entrance', async ({ context, page }) => {
    await keepOffProdApi(context);
    await page.goto(`${SITE}/`, { waitUntil: 'domcontentloaded' });
    const lowest: number[] = [];
    for (let i = 0; i < 25; i++) {
      lowest.push(await page.evaluate(drawnOpacity, '.hero__cta a, .hero__cta .btn'));
      await page.waitForTimeout(200);
    }

    expect(Math.min(...lowest)).toBeGreaterThan(0.95);
  });
});
