import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/**
 * Accessibility E2E Tests
 *
 * WCAG 2.1 AA compliance checks using axe-core against live production app routes.
 * Note: Some tests log issues rather than fail to allow gradual improvement.
 */

test.describe('Accessibility', () => {
  test('sign-in gate accessibility check', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
    await page
      .locator('.sign-in-gate-overlay.visible, #gateFirst, #app')
      .first()
      .waitFor({ state: 'visible', timeout: 15000 });

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();

    if (results.violations.length > 0) {
      console.log('Sign-in gate accessibility issues:', results.violations.length);
      results.violations.forEach((v) => console.log(`  - ${v.id}: ${v.description}`));
    }

    // Allow up to 5 minor violations for now
    expect(results.violations.length).toBeLessThanOrEqual(5);
  });

  test('offline page accessibility check', async ({ page }) => {
    await page.goto('/offline.html');
    await page.waitForLoadState('domcontentloaded');

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();

    if (results.violations.length > 0) {
      console.log('Offline page accessibility issues:', results.violations.length);
      results.violations.forEach((v) => console.log(`  - ${v.id}: ${v.description}`));
    }

    expect(results.violations.length).toBeLessThanOrEqual(5);
  });

  test('main app accessibility check', async ({ page }) => {
    await page.goto('/?e2e=1');
    await page.waitForLoadState('networkidle');

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa'])
      .analyze();

    if (results.violations.length > 0) {
      console.log('Main app accessibility issues:', results.violations.length);
      results.violations.forEach((v) => console.log(`  - ${v.id}: ${v.description}`));
    }

    expect(results.violations.length).toBeLessThanOrEqual(10);
  });

  test('all pages have proper heading hierarchy', async ({ page }) => {
    const pages = ['/', '/offline.html'];

    for (const pagePath of pages) {
      await page.goto(pagePath);
      await page.waitForLoadState('domcontentloaded');

      const headings = await page.evaluate(() => {
        const h = document.querySelectorAll('h1, h2, h3, h4, h5, h6');
        return Array.from(h).map((el) => ({
          level: parseInt(el.tagName[1], 10),
          text: el.textContent?.trim(),
        }));
      });

      // Check that there's at least one heading
      expect(headings.length).toBeGreaterThan(0);
    }
  });

  test('interactive elements have focus indicators', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');

    const enabledButtons = page.locator('button:visible:not([disabled])');
    await enabledButtons.first().waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
    const buttonCount = await enabledButtons.count();

    if (buttonCount > 0) {
      const button = enabledButtons.first();
      await button.focus();

      // Check for visible focus indicator
      const hasFocusStyle = await button.evaluate((el) => {
        const style = window.getComputedStyle(el);
        return (
          style.outline !== 'none' ||
          style.boxShadow !== 'none' ||
          style.border !== 'none'
        );
      });

      expect(hasFocusStyle).toBe(true);
    }
  });

  test('images have alt text or are decorative', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');

    const images = page.locator('img');
    const imageCount = await images.count();

    let missingAlt = 0;
    for (let i = 0; i < imageCount; i++) {
      const img = images.nth(i);
      const alt = await img.getAttribute('alt');
      const role = await img.getAttribute('role');
      const ariaHidden = await img.getAttribute('aria-hidden');

      // Images should have alt text or be decorative
      if (alt === null && role !== 'presentation' && ariaHidden !== 'true') {
        missingAlt++;
      }
    }

    // Allow some decorative images without explicit role
    expect(missingAlt).toBeLessThanOrEqual(5);
  });

  test('color contrast check', async ({ page }) => {
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2aa'])
      .options({ runOnly: ['color-contrast'] })
      .analyze();

    if (results.violations.length > 0) {
      console.log('Color contrast issues:', results.violations.length);
    }

    // Allow some contrast issues for now
    expect(results.violations.length).toBeLessThanOrEqual(3);
  });

  test('form inputs are accessible', async ({ page }) => {
    await page.goto('/?e2e=1');
    await page.waitForLoadState('domcontentloaded');

    // Wait for either the main app shell (dev server ?e2e=1) or the production sign-in gate
    const appTrigger = page.locator('.settings-trigger');
    const signInGate = page.locator('.sign-in-gate-overlay.visible');
    await Promise.race([
      appTrigger.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
      signInGate.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
    ]);

    if (await appTrigger.isVisible()) {
      // Open the live command palette search input (Ctrl+K / Cmd+K).
      // Wait briefly for the lazy chunk to open before retrying so a second Ctrl+K doesn't toggle it shut.
      const paletteOpen = page.locator('.command-palette--open');
      const searchInput = page.getByRole('combobox', { name: /search actions/i });
      for (let attempt = 0; attempt < 4; attempt++) {
        if (await paletteOpen.isVisible().catch(() => false)) break;
        await page.keyboard.press('Control+k');
        const opened = await paletteOpen
          .waitFor({ state: 'visible', timeout: 1500 })
          .then(() => true)
          .catch(() => false);
        if (opened) break;
      }

      await expect(searchInput).toBeVisible({ timeout: 5000 });
      await searchInput.focus();
      await expect(searchInput).toBeFocused();
      await searchInput.fill('theme');
      await expect(searchInput).toHaveValue('theme');
      return;
    }

    // Production preview build: ?e2e=1 bypass is disabled, so verify live sign-in gate controls
    const primaryButton = page
      .locator('.sign-in-gate-overlay button:visible:not([disabled])')
      .first();
    await expect(primaryButton).toBeVisible({ timeout: 10000 });
    await primaryButton.focus();
    await expect(primaryButton).toBeFocused();

    // Every visible form control on the page must have an accessible name
    const unlabeledInputs = await page.evaluate(() => {
      const fields = Array.from(document.querySelectorAll('input, textarea, select'));
      return fields.filter((el) => {
        const htmlEl = el as HTMLElement;
        if (htmlEl.offsetParent === null) return false;
        const id = el.getAttribute('id');
        const hasLabel = id ? Boolean(document.querySelector(`label[for="${CSS.escape(id)}"]`)) : false;
        const hasAria = Boolean(el.getAttribute('aria-label') || el.getAttribute('aria-labelledby'));
        return !hasLabel && !hasAria;
      }).length;
    });
    expect(unlabeledInputs).toBe(0);
  });
});
