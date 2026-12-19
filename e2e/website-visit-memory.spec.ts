/**
 * ferni.ai counts a visit once per browser session, only after cookie consent,
 * and never tells a visitor "we started a conversation" because they read a page.
 *
 * Four scripts used to add one to ferni_visit_count on every load, so a first
 * visit read as "returning" by the time the final CTA ran.
 *
 * Needs a built site: cd apps/website/ferni-website && npm run build
 */

import { expect, test, type Page } from '@playwright/test';

import { keepOffProdApi, serveBuiltSite, type BuiltSite } from './built-site-server';

const PORT = 8771;
const SITE = `http://127.0.0.1:${PORT}`;

let site: BuiltSite | undefined;

const visitCount = (page: Page): Promise<string | null> =>
  page.evaluate(() => localStorage.getItem('ferni_visit_count'));

const finalCta = (page: Page) => page.locator('.final-cta__subhead');

test.describe('ferni.ai visit memory', () => {
  test.beforeAll(async () => {
    site = await serveBuiltSite(PORT);
  });

  test.afterAll(() => {
    site?.stop();
  });

  test('a first visit stores nothing before consent and is never greeted as returning', async ({
    context,
    page,
  }) => {
    await keepOffProdApi(context);
    await page.goto(`${SITE}/`, { waitUntil: 'load' });
    await page.goto(`${SITE}/about/`, { waitUntil: 'load' });
    await page.goto(`${SITE}/`, { waitUntil: 'load' });
    await page.waitForTimeout(1500);

    expect(await visitCount(page)).toBeNull();
    const visitKeys = await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => /visit/i.test(key))
    );
    expect(visitKeys).toEqual([]);
    await expect(finalCta(page)).not.toContainText('We started a conversation');
  });

  test('after consent, many pages in one session count as one visit', async ({ context, page }) => {
    await keepOffProdApi(context);
    await context.addInitScript(() => localStorage.setItem('ferni_cookies', 'accepted'));
    for (const path of ['/', '/about/', '/', '/team/', '/']) {
      await page.goto(`${SITE}${path}`, { waitUntil: 'load' });
    }
    await page.waitForTimeout(1500);

    expect(await visitCount(page)).toBe('1');
    await expect(finalCta(page)).not.toContainText('We started a conversation');
    await expect(page.locator('html')).not.toHaveAttribute('data-returning', 'true');
  });

  test('a real return visit in a new session counts once more, and still claims no conversation', async ({
    browser,
  }) => {
    const first = await browser.newContext();
    await keepOffProdApi(first);
    await first.addInitScript(() => localStorage.setItem('ferni_cookies', 'accepted'));
    const page = await first.newPage();
    await page.goto(`${SITE}/`, { waitUntil: 'load' });
    await page.waitForTimeout(500);
    const storage = await first.storageState();
    await first.close();

    // A new context keeps localStorage but starts a new browser session.
    const second = await browser.newContext({ storageState: storage });
    await keepOffProdApi(second);
    const again = await second.newPage();
    await again.goto(`${SITE}/`, { waitUntil: 'load' });
    await again.waitForTimeout(1500);

    expect(await visitCount(again)).toBe('2');
    await expect(again.locator('html')).toHaveAttribute('data-returning', 'true');
    await expect(finalCta(again)).not.toContainText('We started a conversation');
    await second.close();
  });
});
