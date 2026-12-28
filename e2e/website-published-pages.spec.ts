/**
 * ferni.ai publishes only pages meant for visitors, and says nothing about
 * itself in the browser console that it can't back up.
 *
 * Design research, demos, drafts and an old full-length home page were served
 * at public URLs (/preview/pixar-polish/, /story-brand/ ...), and two scripts
 * printed "5 Superhuman Capabilities Active: ... (reading the future)".
 *
 * Needs a built site: cd apps/website/ferni-website && npm run build
 */

import { expect, test } from '@playwright/test';

import { keepOffProdApi, serveBuiltSite, type BuiltSite } from './built-site-server';

const PORT = 8773;
const SITE = `http://127.0.0.1:${PORT}`;

const INTERNAL = [
  '/pages/',
  '/pages/animation-guide/',
  '/pages/cinematic-demo/',
  '/preview/pixar-polish/',
  '/story-brand/',
  '/waitlist-index/',
  '/images/eye-moodboard/',
  '/images/icon-research/',
  '/images/comparison/',
  '/audio/README/',
  '/images/generated/README/',
  // Notes kept next to media files, copied as-is by a folder passthrough.
  '/audio/README.md',
  '/videos/generated/README.md',
  '/images/stock-lifestyle/BRAND-ASSESSMENT.md',
  '/images/stock-lifestyle/COLOR-GRADING-GUIDE.md',
];

let site: BuiltSite | undefined;

test.describe('ferni.ai published pages', () => {
  test.beforeAll(async () => {
    site = await serveBuiltSite(PORT);
  });

  test.afterAll(() => {
    site?.stop();
  });

  test('internal pages are not published', async ({ request }) => {
    const served: string[] = [];
    for (const path of INTERNAL) {
      const response = await request.get(`${SITE}${path}`);
      if (response.status() !== 404) served.push(`${path} ${response.status()}`);
    }
    expect(served).toEqual([]);
  });

  test('the console makes no capability claims on load', async ({ context, page }) => {
    await keepOffProdApi(context);
    const printed: string[] = [];
    page.on('console', (message) => printed.push(message.text()));
    for (const path of ['/', '/about/']) {
      await page.goto(`${SITE}${path}`, { waitUntil: 'load' });
      await page.waitForTimeout(1500);
    }
    expect(printed.filter((text) => /capabilit|superhuman|subliminal|future/i.test(text))).toEqual(
      []
    );
  });
});
