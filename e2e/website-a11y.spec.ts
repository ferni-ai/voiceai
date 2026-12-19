/**
 * ferni.ai's top pages pass an automated accessibility audit in light and
 * dark mode, and work from the keyboard (award plan move 3).
 *
 * axe-core checks WCAG 2.2 A and AA rules on each page, in both colour
 * schemes, after the page's scripts have run. Every violation fails, so the
 * list stays at zero. On Dec 16 main had six: Maya and Jordan's role text
 * at 3:1 on /about/, /capabilities/ and /team/ (the light persona text
 * tokens were the brand colour, not its AA text shade), and dark-mode links
 * on /about/, /capabilities/ and /privacy/ told apart from text by colour
 * alone.
 *
 * The keyboard walk tabs through up to 30 stops of each page: with a
 * nav, the first stop is a skip link to an element that exists; no stop is
 * hidden (zero size, or inside aria-hidden or inert); no element is a stop
 * twice in a row; and every stop but the skip link (which shows itself)
 * draws a focus ring. /use-cases/ had a second skip link from main.js
 * pointing at a #features it doesn't have, and an empty 0x0 menu button.
 *
 * Needs a built site: cd apps/website/ferni-website && npm run build
 */

import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import { keepOffProdApi, serveBuiltSite, type BuiltSite } from './built-site-server';

const PORT = 8779;
const SITE = `http://127.0.0.1:${PORT}`;
const TAB_STOPS = 30;

const PAGES = [
  '/',
  '/about/',
  '/capabilities/',
  '/faq/',
  '/how-it-works/',
  '/team/',
  '/compare/',
  '/use-cases/',
  '/give/',
  '/privacy/',
];

let site: BuiltSite | undefined;

async function open(page: Page, path: string): Promise<void> {
  await page.goto(`${SITE}${path}`, { waitUntil: 'load' });
  // Scripts that add or restyle content run after load.
  await page.waitForTimeout(800);
}

interface Stop {
  key: string;
  label: string;
  skipLink: boolean;
  ring: boolean;
  hidden: boolean;
}

function focusedStop(page: Page): Promise<Stop | null> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const box = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
    const path: string[] = [];
    for (let node: Element | null = el; node; node = node.parentElement) {
      path.unshift(`${node.tagName}:${Array.from(node.parentElement?.children ?? []).indexOf(node)}`);
    }
    return {
      key: path.join('>'),
      label: `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)}"`,
      skipLink:
        el.tagName === 'A' &&
        (el.getAttribute('href') ?? '').startsWith('#') &&
        /skip to/i.test(el.textContent ?? ''),
      ring: outline || style.boxShadow !== 'none',
      hidden:
        box.width === 0 || box.height === 0 || Boolean(el.closest('[aria-hidden="true"], [inert]')),
    };
  });
}

test.describe('ferni.ai accessibility', () => {
  test.beforeAll(async () => {
    site = await serveBuiltSite(PORT);
  });

  test.afterAll(() => {
    site?.stop();
  });

  for (const scheme of ['light', 'dark'] as const) {
    for (const path of PAGES) {
      test(`${path} passes axe in ${scheme} mode`, async ({ context, page }) => {
        await keepOffProdApi(context);
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
        await open(page, path);

        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        const found = violations.flatMap((v) =>
          v.nodes.map((n) => `${v.id}: ${n.target.join(' ')} (${n.any[0]?.message ?? v.help})`)
        );
        expect(found).toEqual([]);
      });
    }
  }

  for (const path of PAGES) {
    test(`${path} works from the keyboard`, async ({ context, page }) => {
      await keepOffProdApi(context);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await open(page, path);

      const hasNav = (await page.locator('nav').count()) > 0;
      const problems: string[] = [];
      let previous = '';
      let first = '';
      for (let i = 0; i < TAB_STOPS; i++) {
        await page.keyboard.press('Tab');
        const stop = await focusedStop(page);
        if (!stop) continue;
        // A short page wraps back to its first stop: the walk is done.
        if (stop.key === first) break;
        first ||= stop.key;
        if (i === 0 && hasNav) {
          if (!stop.skipLink) problems.push(`first stop is ${stop.label}, not a skip link`);
          else {
            const target = await page.evaluate(
              () => (document.activeElement as HTMLAnchorElement).hash.slice(1)
            );
            if (!(await page.locator(`[id="${target}"]`).count()))
              problems.push(`skip link points at #${target}, which is missing`);
          }
        } else if (stop.skipLink) {
          problems.push(`stop ${i} is a second skip link`);
        }
        if (stop.hidden) problems.push(`stop ${i} ${stop.label} can't be seen`);
        if (!stop.ring && !stop.skipLink) problems.push(`stop ${i} ${stop.label} shows no focus ring`);
        if (stop.key === previous) problems.push(`stop ${i} ${stop.label} repeats`);
        previous = stop.key;
      }
      expect(problems).toEqual([]);
    });
  }
});
