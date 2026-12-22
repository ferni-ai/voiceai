/**
 * First-paint runtime budget, zero-popup, touch-target, and RTL E2E gate.
 *
 * Runs in CI via `playwright.first-paint.config.ts` against the real Vite
 * production build on both phone (Pixel 7) and desktop (1440x900) viewports:
 * - Zero uncaught `pageerror` events on cold load
 * - Zero unsolicited "Someone new?" speaker-change popups on idle load
 * - Zero horizontal overflow and >= 44px primary sign-in CTA touch target
 * - Clean RTL layout (`dir="rtl"`, `.rtl` class, zero overflow) for `ar` and `he`
 */

import { expect, test, type Page } from '@playwright/test';

async function stubExternalFonts(page: Page): Promise<void> {
  if (!process.env.FIRST_PAINT_WEB_FONTS) {
    await page.route(/^https:\/\/fonts\.(googleapis|gstatic)\.com\//, (route) => route.abort());
  }
}

test.describe('Web SOTA Runtime Budget, Zero-Popup & RTL Gate', () => {
  test('cold load has zero page errors, zero speaker popups, fits viewport, and has >= 44px CTA', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));
    await stubExternalFonts(page);

    await page.goto('/');
    await expect(page.locator('.sign-in-gate-overlay')).toBeVisible({ timeout: 20_000 });

    // No unsolicited "Someone new?" speaker popup may appear on idle load
    await expect(page.locator('.speaker-change-indicator.visible')).toHaveCount(0);
    await expect(page.getByText('Someone new?')).toHaveCount(0);

    // Zero horizontal overflow at the active project viewport width
    const viewport = page.viewportSize();
    expect(viewport).not.toBeNull();
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBeLessThanOrEqual(viewport!.width);

    // Primary sign-in CTA must be visible and meet the WCAG / iOS 44px minimum height
    const googleBtn = page.locator('[data-provider="google"]');
    await expect(googleBtn).toBeVisible();
    const box = await googleBtn.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.height).toBeGreaterThanOrEqual(44);

    expect(pageErrors).toEqual([]);
  });

  for (const locale of ['ar', 'he'] as const) {
    test(`RTL locale (${locale}) sets dir="rtl", .rtl class, and stays overflow-free`, async ({
      page,
    }) => {
      const pageErrors: Error[] = [];
      page.on('pageerror', (err) => pageErrors.push(err));
      await stubExternalFonts(page);

      await page.addInitScript((loc) => {
        localStorage.setItem('ferni_locale', loc);
      }, locale);

      await page.goto('/');
      await expect(page.locator('.sign-in-gate-overlay')).toBeVisible({ timeout: 20_000 });

      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      const hasRtlClass = await page.evaluate(() =>
        document.documentElement.classList.contains('rtl')
      );
      expect(hasRtlClass).toBe(true);

      const viewport = page.viewportSize();
      expect(viewport).not.toBeNull();
      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(viewport!.width);

      expect(pageErrors).toEqual([]);
    });
  }
});
