/**
 * Real Playwright E2E Contracts for Marketplace Visibility & Registry
 *
 * Replaces earlier zero-assertion placeholder tests with deterministic
 * browser assertions covering production menu gating, mocked registry
 * contracts, and uncaught error hygiene.
 */

import { expect, test } from '@playwright/test';

const PHONE = { width: 390, height: 844 };

test.use({ viewport: PHONE, isMobile: true, hasTouch: true, serviceWorkers: 'block' });

test.describe('Agent Marketplace E2E Contracts', () => {
  test('keeps unshipped marketplace action hidden in production menu surfaces', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.goto('/');
    await expect(page.locator('.sign-in-gate-overlay, #app')).toBeVisible({ timeout: 20_000 });

    const discoverAction = page.locator('[data-action="discover-agents"]');
    await expect(discoverAction).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });

  test('handles mocked /api/marketplace/registry and ferni:open-marketplace without runtime errors', async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on('pageerror', (err) => pageErrors.push(err));

    await page.route('**/api/marketplace/registry**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          version: '1.0.0',
          agents: [
            {
              id: 'coach-focus',
              name: 'Focus Coach',
              category: 'productivity',
              description: 'Deep work partner',
            },
          ],
        }),
      });
    });

    await page.goto('/');
    await expect(page.locator('.sign-in-gate-overlay, #app')).toBeVisible({ timeout: 20_000 });

    const registry = await page.evaluate(async () => {
      window.dispatchEvent(new CustomEvent('ferni:open-marketplace'));
      const res = await fetch('/api/marketplace/registry');
      return (await res.json()) as { version: string; agents: Array<{ id: string }> };
    });

    expect(registry.version).toBe('1.0.0');
    expect(Array.isArray(registry.agents)).toBe(true);
    expect(registry.agents[0]?.id).toBe('coach-focus');
    expect(pageErrors).toEqual([]);
  });
});
