/**
 * The ferni.ai mobile menu works by keyboard and stays out of the way when
 * closed: no Tab stops inside it, focus moves in when it opens, Escape closes
 * it and focus returns to the menu button.
 *
 * Four layouts had their own copy of the menu code, and none took the closed
 * menu out of the tab order: desktop keyboard users tabbed through seven
 * invisible links.
 *
 * Needs a built site: cd apps/website/ferni-website && npm run build
 */

import { expect, test, type Page } from '@playwright/test';

import { keepOffProdApi, serveBuiltSite, type BuiltSite } from './built-site-server';

const PORT = 8774;
const SITE = `http://127.0.0.1:${PORT}`;
const PAGES = ['/', '/about/', '/privacy/', '/blog/'];

let site: BuiltSite | undefined;

const focusInMenu = (page: Page): Promise<boolean> =>
  page.evaluate(() => !!document.activeElement?.closest('#mobileMenu'));

test.describe('ferni.ai mobile menu', () => {
  test.beforeAll(async () => {
    site = await serveBuiltSite(PORT);
  });

  test.afterAll(() => {
    site?.stop();
  });

  for (const path of PAGES) {
    test(`the closed menu has no Tab stops on desktop (${path})`, async ({ context, page }) => {
      await keepOffProdApi(context);
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(`${SITE}${path}`, { waitUntil: 'load' });
      await page.waitForTimeout(500);

      let stops = 0;
      for (let i = 0; i < 40; i++) {
        await page.keyboard.press('Tab');
        if (await focusInMenu(page)) stops++;
      }
      expect(stops).toBe(0);
    });

    test(`the menu opens, takes focus and closes with Escape (${path})`, async ({
      context,
      page,
    }) => {
      await keepOffProdApi(context);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(`${SITE}${path}`, { waitUntil: 'load' });
      await page.waitForTimeout(500);

      const toggle = page.locator('#mobileMenuToggle');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(toggle).toHaveAttribute('aria-controls', 'mobileMenu');
      await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(await focusInMenu(page)).toBe(true);

      await page.keyboard.press('Escape');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('#mobileMenu')).not.toHaveClass(/is-open/);
      await expect(toggle).toBeFocused();
    });
  }
});
