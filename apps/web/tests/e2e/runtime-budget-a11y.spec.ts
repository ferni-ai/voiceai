/**
 * Playwright Runtime Budget, Zero-Popup, Mobile & RTL E2E Gate
 *
 * Runs against the real web app in Chromium at phone width to guarantee:
 * - Zero uncaught page errors on cold load
 * - Zero unsolicited "Someone new?" speaker-change popups on idle load
 * - Zero horizontal overflow and >= 44px primary CTA tap targets on mobile (390x844)
 * - Clean RTL layout (`dir="rtl"` + `.rtl` class + zero overflow) for Arabic (`ar`) and Hebrew (`he`)
 */

import { expect, test } from '@playwright/test';

const PHONE = { width: 390, height: 844 };

test.use({ viewport: PHONE, isMobile: true, hasTouch: true, serviceWorkers: 'block' });

test.describe('Web SOTA Runtime Budget, Mobile & RTL E2E Gate', () => {
  test('cold load has zero page errors, zero unsolicited speaker popups, and fits mobile width', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/');
    await expect(page.locator('.sign-in-gate-overlay, #app')).toBeVisible({ timeout: 20_000 });

    // No unsolicited "Someone new?" speaker popup may ever appear on idle load
    await expect(page.locator('.speaker-change-indicator.visible')).toHaveCount(0);
    await expect(page.getByText('Someone new?')).toHaveCount(0);

    // Zero horizontal overflow on phone width
    const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(scrollWidth).toBeLessThanOrEqual(PHONE.width);

    // Primary sign-in button meets WCAG / iOS 44px minimum touch target height when shown
    const googleBtn = page.locator('[data-provider="google"]');
    if (await googleBtn.isVisible()) {
      const box = await googleBtn.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.height).toBeGreaterThanOrEqual(44);
    }

    expect(pageErrors).toEqual([]);
  });

  for (const locale of ['ar', 'he'] as const) {
    test(`RTL locale (${locale}) sets dir="rtl" and keeps mobile layout overflow-free`, async ({
      page,
    }) => {
      const pageErrors: Error[] = [];
      page.on('pageerror', (err) => pageErrors.push(err));

      await page.addInitScript((loc) => {
        localStorage.setItem('ferni_locale', loc);
      }, locale);

      await page.goto('/');
      await expect(page.locator('.sign-in-gate-overlay, #app')).toBeVisible({ timeout: 20_000 });

      await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
      const hasRtlClass = await page.evaluate(() =>
        document.documentElement.classList.contains('rtl')
      );
      expect(hasRtlClass).toBe(true);

      const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
      expect(scrollWidth).toBeLessThanOrEqual(PHONE.width);
      expect(pageErrors).toEqual([]);
    });
  }
});
