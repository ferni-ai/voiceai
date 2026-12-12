import { test, expect } from '@playwright/test';

/**
 * Onboarding Flow E2E Tests
 *
 * Tests the live first-time user experience (sign-in welcome gate on `/`)
 * and the in-app guided onboarding tour (`onboarding.ui.ts`).
 */

test.describe('First-Time Welcome Gate', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.clear();
    });
    await page.goto('/');
    await page.waitForLoadState('domcontentloaded');
  });

  test('displays welcome screen on first visit', async ({ page }) => {
    const heading = page.getByRole('heading', { name: /welcome to ferni/i });
    await expect(heading).toBeVisible({ timeout: 15000 });

    const googleButton = page.locator(
      '.sign-in-gate-overlay button:visible:not([disabled]), #gateFirst button:visible'
    );
    await expect(googleButton.first()).toBeVisible({ timeout: 15000 });
  });

  test('is keyboard accessible', async ({ page }) => {
    const primaryButton = page
      .locator('.sign-in-gate-overlay button:visible:not([disabled])')
      .first();
    await expect(primaryButton).toBeVisible({ timeout: 15000 });

    await primaryButton.focus();
    await expect(primaryButton).toBeFocused();
  });

  test('works on mobile viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.reload();
    await page.waitForLoadState('domcontentloaded');

    const heading = page.getByRole('heading', { name: /welcome to ferni/i });
    await expect(heading).toBeVisible({ timeout: 15000 });

    const primaryButton = page
      .locator('.sign-in-gate-overlay button:visible:not([disabled])')
      .first();
    await expect(primaryButton).toBeVisible({ timeout: 15000 });

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(hasHorizontalOverflow).toBe(false);
  });
});

test.describe('In-App Guided Onboarding Tour', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.removeItem('ferni:onboarding:complete');
    });
    await page.goto('/?e2e=1');
    await page.waitForLoadState('domcontentloaded');

    const trigger = page.locator('.settings-trigger');
    const signInGate = page.locator('.sign-in-gate-overlay.visible');
    await Promise.race([
      trigger.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
      signInGate.waitFor({ state: 'visible', timeout: 15000 }).catch(() => {}),
    ]);

    test.skip(
      !(await trigger.isVisible()),
      'Production build disables ?e2e=1 dev bypass; guided tour requires signed-in session'
    );
  });

  test('steps through and completes the guided onboarding tour', async ({ page }) => {
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('ferni:start-tour'));
    });

    const overlay = page.locator('.onboarding--visible');
    await expect(overlay).toBeVisible({ timeout: 10000 });

    // Should render all 4 tour progress dots
    const dots = overlay.locator('.onboarding__dot');
    await expect(dots).toHaveCount(4);

    // Step 1 -> 2 -> 3 -> 4 -> Complete
    for (let step = 0; step < 3; step++) {
      await overlay.locator('[data-action="next"]').click();
      await expect(dots.nth(step + 1)).toHaveClass(/onboarding__dot--active/);
    }

    // Back button works before completing
    await overlay.locator('[data-action="prev"]').click();
    await expect(dots.nth(2)).toHaveClass(/onboarding__dot--active/);

    // Advance to final step and finish
    await overlay.locator('[data-action="next"]').click();
    await overlay.locator('[data-action="next"]').click();

    await expect(overlay).toBeHidden();
    const completed = await page.evaluate(() => localStorage.getItem('ferni:onboarding:complete'));
    expect(completed).toBe('true');
  });

  test('can skip the guided tour with Escape or Skip button', async ({ page }) => {
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('ferni:start-tour'));
    });

    const overlay = page.locator('.onboarding--visible');
    await expect(overlay).toBeVisible({ timeout: 10000 });

    await overlay.locator('[data-action="skip"]').click();
    await expect(overlay).toBeHidden();

    const completed = await page.evaluate(() => localStorage.getItem('ferni:onboarding:complete'));
    expect(completed).toBe('true');
  });
});
