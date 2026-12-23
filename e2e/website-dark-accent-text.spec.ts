/**
 * Built ferni.ai pages in system dark mode: the two kinds of text the
 * general contrast check skips. Gradient headline words ("& Anxiety",
 * "Real results.") paint their colour through background-clip, and the
 * skip link sits off-screen until the first Tab. Both shipped dark sage or
 * dark ink on dark (2.3:1 and 2.96:1, issue #6046).
 *
 * Needs a built site: cd apps/website/ferni-website && npm run build
 */

import { expect, test, type Page } from '@playwright/test';

import { keepOffProdApi, serveBuiltSite, type BuiltSite } from './built-site-server';
import { installColourReader, type Rgba } from './computed-colour';

const PORT = 8776;
const SITE = `http://127.0.0.1:${PORT}`;

/** Pages whose headline has a .text-gradient word. */
const GRADIENT_PAGES = ['/use-cases/', '/use-cases/stress/', '/compare/', '/marketplace/'];
/** Base-layout pages and the home page (/compare/ has no skip link). */
const SKIP_LINK_PAGES = ['/use-cases/', '/use-cases/stress/', '/marketplace/', '/accessibility/', '/'];

let site: BuiltSite | undefined;

async function open(page: Page, path: string): Promise<void> {
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  const response = await page.goto(`${SITE}${path}`, { waitUntil: 'networkidle' });
  expect(response?.ok()).toBe(true);
  await installColourReader(page);
}

/** Contrast of each gradient stop of the first .text-gradient against the page. */
async function gradientWordRatios(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const reader = window.ferniColour;
    if (!reader) throw new Error('colour reader not installed');
    const lum = ({ r, g, b }: Rgba): number => {
      const [lr, lg, lb] = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    };
    const word = document.querySelector('.text-gradient');
    if (!word) throw new Error('no .text-gradient on this page');
    const page = lum(reader.read(getComputedStyle(document.body).backgroundColor));
    return reader.stops(getComputedStyle(word).backgroundImage).map((stop) => {
      const l = lum(stop);
      return Math.round(((Math.max(l, page) + 0.05) / (Math.min(l, page) + 0.05)) * 100) / 100;
    });
  });
}

/** Contrast of the skip link's text on its own fill, once Tab shows it. */
async function skipLinkRatio(page: Page): Promise<number> {
  await page.keyboard.press('Tab');
  return page.evaluate(() => {
    const reader = window.ferniColour;
    if (!reader) throw new Error('colour reader not installed');
    const link = document.activeElement;
    if (!link?.classList.contains('skip-link')) throw new Error('first Tab did not reach the skip link');
    const style = getComputedStyle(link);
    const lum = ({ r, g, b }: Rgba): number => {
      const [lr, lg, lb] = [r, g, b].map((v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
    };
    const fg = lum(reader.read(style.color));
    const bg = lum(reader.read(style.backgroundColor));
    return Math.round(((Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)) * 100) / 100;
  });
}

test.describe('ferni.ai accent text in dark mode', () => {
  test.beforeAll(async () => {
    site = await serveBuiltSite(PORT);
  });

  test.afterAll(() => {
    site?.stop();
  });

  test.beforeEach(async ({ context }) => {
    await keepOffProdApi(context);
  });

  for (const path of GRADIENT_PAGES) {
    test(`${path} gradient headline word reaches 3:1 at every stop`, async ({ page }) => {
      await open(page, path);
      const ratios = await gradientWordRatios(page);
      expect(ratios.length).toBeGreaterThan(1);
      expect(ratios.filter((r) => r < 3)).toEqual([]);
    });
  }

  for (const path of SKIP_LINK_PAGES) {
    test(`${path} skip link reaches 4.5:1`, async ({ page }) => {
      await open(page, path);
      expect(await skipLinkRatio(page)).toBeGreaterThanOrEqual(4.5);
    });
  }
});
