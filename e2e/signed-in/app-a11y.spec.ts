/**
 * The signed-in app passes an automated accessibility audit and works from
 * the keyboard (award move 38: accessibility as craft in the app, not only
 * on ferni.ai, which e2e/website-a11y.spec.ts already gates).
 *
 * axe-core checks WCAG 2.2 A and AA rules on the home screen, the open menu
 * and each main panel, after their scripts have run. Every failing rule
 * fails the test, so the count stays at zero. On Dec 29 main had one rule
 * failing on three controls (label-content-name-mismatch, WCAG 2.5.3): the
 * "How I reach you" and "What Ferni knows" menu rows and the relationship
 * progress pill were named by an aria-label that left out their visible words.
 *
 * The keyboard walk tabs through up to 25 stops on the home screen: no stop
 * is hidden (zero size, or inside aria-hidden or inert), no element is a stop
 * twice in a row, and every stop draws a visible focus ring.
 *
 * Needs the signed-in local stack (scripts/e2e/start-signed-in-stack.sh).
 */
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

import {
  createUser,
  expectHome,
  newPanel,
  openSettingsMenu,
  shownDialogs,
  signIn,
} from './support';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
const TAB_STOPS = 25;
const PANELS = [
  'journal',
  'contacts',
  'all-connections',
  'notifications',
  'theme',
  'help',
] as const;

async function failingRules(page: Page, scope?: string): Promise<string[]> {
  let builder = new AxeBuilder({ page }).withTags(TAGS);
  if (scope) builder = builder.include(scope);
  const { violations } = await builder.analyze();
  return violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

test.beforeEach(async ({ page }) => {
  await signIn(page, await createUser());
  await expectHome(page);
  // Late-rendered home content (roster, greeting) settles before the audit.
  await page.waitForTimeout(1_000);
});

test('home screen: no accessibility failures', async ({ page }) => {
  expect(await failingRules(page)).toEqual([]);
});

test('open menu: no accessibility failures', async ({ page }) => {
  await openSettingsMenu(page);
  await page.waitForTimeout(400);
  expect(await failingRules(page, '.settings-menu')).toEqual([]);
});

for (const action of PANELS) {
  test(`${action} panel: no accessibility failures`, async ({ page }) => {
    await openSettingsMenu(page);
    const before = await shownDialogs(page);
    await page.locator(`.settings-menu [data-action="${action}"]`).click();
    const panel = await newPanel(page, before, action);
    await page.waitForTimeout(1_200);
    const id = await panel.getAttribute('data-e2e-dialog');
    expect(await failingRules(page, `[data-e2e-dialog="${id}"]`)).toEqual([]);
  });
}

interface Stop {
  key: string;
  label: string;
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
      path.unshift(
        `${node.tagName}:${Array.from(node.parentElement?.children ?? []).indexOf(node)}`
      );
    }
    return {
      key: path.join('>'),
      label: `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40)}"`,
      ring: outline || style.boxShadow !== 'none',
      hidden:
        box.width === 0 || box.height === 0 || el.closest('[aria-hidden="true"], [inert]') !== null,
    };
  });
}

test('home screen works from the keyboard: every stop is visible and shows focus', async ({
  page,
}) => {
  const problems: string[] = [];
  let last = '';
  for (let i = 0; i < TAB_STOPS; i++) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(60);
    const stop = await focusedStop(page);
    if (!stop) continue;
    if (stop.key === last) problems.push(`stop ${i + 1} repeats ${stop.label}`);
    if (stop.hidden) problems.push(`stop ${i + 1} is hidden: ${stop.label}`);
    if (!stop.hidden && !stop.ring)
      problems.push(`stop ${i + 1} shows no focus ring: ${stop.label}`);
    last = stop.key;
  }
  expect(problems).toEqual([]);
});
