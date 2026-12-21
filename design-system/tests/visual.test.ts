/**
 * Design System E2E & Token Verification Tests
 *
 * Run with: pnpm design-system:test
 */

import { test, expect } from '@playwright/test';

const PERSONAS = ['ferni', 'peter', 'alex', 'maya', 'jordan', 'nayan'] as const;

test.describe('Design System Site & Playground', () => {
  test('style guide landing page serves 200 OK with design tokens and all personas', async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const response = await page.goto('/');
    expect(response?.status()).toBe(200);

    await expect(page).toHaveTitle(/Ferni Design System/i);
    await expect(page.locator('.persona-card')).toHaveCount(PERSONAS.length);

    const tokensLoaded = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      return {
        primary: style.getPropertyValue('--color-text-primary').trim(),
        bg: style.getPropertyValue('--color-background-primary').trim(),
      };
    });
    expect(tokensLoaded.primary).not.toBe('');
    expect(tokensLoaded.bg).not.toBe('');
    expect(pageErrors).toEqual([]);
  });

  test('themes expose distinct zen and midnight tokens', async ({ page }) => {
    await page.goto('/');

    const zenTokens = await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'zen');
      const style = getComputedStyle(document.documentElement);
      return {
        bg: style.getPropertyValue('--color-background-primary').trim(),
        text: style.getPropertyValue('--color-text-primary').trim(),
      };
    });

    const midnightTokens = await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'midnight');
      const style = getComputedStyle(document.documentElement);
      return {
        bg: style.getPropertyValue('--color-background-primary').trim(),
        text: style.getPropertyValue('--color-text-primary').trim(),
      };
    });

    expect(zenTokens.bg).not.toBe('');
    expect(midnightTokens.bg).not.toBe('');
    expect(midnightTokens.bg).not.toBe(zenTokens.bg);
    expect(midnightTokens.text).not.toBe(zenTokens.text);
  });

  test('playground switches persona tokens across all six personas', async ({ page }) => {
    const response = await page.goto('/playground/');
    expect(response?.status()).toBe(200);

    for (const persona of PERSONAS) {
      const btn = page.locator(`.persona-btn[data-persona="${persona}"]`);
      await expect(btn).toBeVisible();
      await btn.click();
      await expect(page.locator('body')).toHaveAttribute('data-persona', persona);
      await expect(btn).toHaveClass(/\bactive\b/);
    }
  });

  test('playground components render visibly with working hover states', async ({ page }) => {
    await page.goto('/playground/');

    const componentGrid = page.locator('.component-grid').first();
    await componentGrid.scrollIntoViewIfNeeded();
    await expect(componentGrid).toBeVisible();

    const primaryBtn = page.locator('#buttons .btn-primary').first();
    await expect(primaryBtn).toBeVisible();
    const box = await primaryBtn.boundingBox();
    expect(box?.width).toBeGreaterThan(40);
    expect(box?.height).toBeGreaterThan(20);

    await primaryBtn.hover();
    await expect(primaryBtn).toBeVisible();

    await expect(page.locator('#buttons .btn-secondary').first()).toBeVisible();
    await expect(page.locator('#avatar .avatar-preview')).toBeVisible();
  });

  test('motion lab plays Web Animations without errors', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/playground/');
    const playBtn = page.locator('#play-motion');
    await playBtn.scrollIntoViewIfNeeded();
    await playBtn.click();

    const activeAnimations = await page.evaluate(() => {
      const target = document.getElementById('motion-target');
      return target ? target.getAnimations().length : 0;
    });
    expect(activeAnimations).toBeGreaterThan(0);
    expect(pageErrors).toEqual([]);
  });

  test('contrast checker validates WCAG AA pass and fail states', async ({ page }) => {
    await page.goto('/playground/');
    const section = page.locator('#contrast');
    await section.scrollIntoViewIfNeeded();

    // Default brand pairing (#2C2520 on #FAF8F5) passes WCAG AA
    await expect(page.locator('#contrast-status')).toHaveClass(/contrast-pass/);
    await expect(page.locator('.contrast-fail')).toHaveCount(0);

    // Low-contrast pairing triggers WCAG AA fail indicator
    await page.fill('#fg-color', '#E5E0D8');
    await page.fill('#bg-color', '#FAF8F5');
    await expect(page.locator('#contrast-status')).toHaveClass(/contrast-fail/);
  });
});
