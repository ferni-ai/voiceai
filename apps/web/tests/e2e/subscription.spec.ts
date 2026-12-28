/**
 * E2E Tests for Subscription Flow
 *
 * Tests the subscription experience against the Vite dev server (?e2e=1):
 * - Free tier roster state
 * - Upgrade modal open, tier display, pricing, Escape & close button
 * - Tier benefits and unlocked team members
 * - Dev mode shortcut smoke checks
 */

import { test, expect, type Page } from '@playwright/test';

const TEAM = [
  { id: 'ferni', name: 'Ferni', isCoordinator: true, colors: null },
  { id: 'maya-santos', name: 'Maya Santos', isCoordinator: false, colors: null },
  { id: 'peter-john', name: 'Peter John', isCoordinator: false, colors: null },
  { id: 'alex-chen', name: 'Alex Chen', isCoordinator: false, colors: null },
  { id: 'jordan-taylor', name: 'Jordan Taylor', isCoordinator: false, colors: null },
];

async function setupSubscriptionMocks(page: Page, paywall = false): Promise<void> {
  await page.route('**/api/agents**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ agents: TEAM }),
    })
  );
  await page.route('**/api/relationship/team-unlocks**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ teamByNeed: true, tier: 'friend' }),
    })
  );
  await page.route('**/subscription/config**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        paywall,
        enabled: paywall,
        stripePublishableKey: null,
        tiers: [
          {
            id: 'free',
            name: 'Free',
            description: 'Always free to talk',
            price: '$0',
            conversationsPerMonth: 5,
            features: ['Core coaching'],
          },
          {
            id: 'friend',
            name: 'Founding Friend',
            description: 'Keep Ferni free for others',
            price: '$12/mo',
            conversationsPerMonth: null,
            features: ['Unlimited conversations', 'Full team'],
            popular: true,
          },
        ],
      }),
    })
  );
  await page.route('**/subscription/status**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        paywall,
        enabled: paywall,
        tier: 'free',
        status: 'active',
        usage: { canStartConversation: true, conversationsRemaining: 5 },
      }),
    })
  );
}

async function openUpgradeModal(page: Page): Promise<void> {
  // Wait for app startup's deferred initSubscriptionUI() (which calls cleanupOrphanedElements())
  await page.waitForSelector('#subscription-styles', { state: 'attached', timeout: 10000 });
  await page.evaluate(async () => {
    localStorage.setItem('ferni:conversation_count', '5');
    localStorage.setItem('ferni:first_session_complete', 'true');
    const { recordPaywallFlag } = await import('/src/services/paywall.service.ts');
    const { showUpgradeModal } = await import('/src/ui/subscription.ui.ts');
    recordPaywallFlag({ paywall: true });
    showUpgradeModal();
  });
  await expect(page.locator('.subscription-modal.subscription-modal--visible')).toBeVisible({
    timeout: 5000,
  });
}

test.describe('Subscription Flow', () => {
  test.beforeEach(async ({ page }) => {
    await setupSubscriptionMocks(page, true);
    await page.addInitScript(() => {
      if (sessionStorage.getItem('sub-e2e-seeded')) return;
      sessionStorage.setItem('sub-e2e-seeded', '1');
      localStorage.setItem('ferni_user_id', 'e2e-subscription');
      localStorage.setItem('ferni:conversation_count', '5');
      localStorage.setItem('ferni:first_session_complete', 'true');
      localStorage.setItem(
        'ferni_roster_prefs',
        JSON.stringify({
          addedMembers: ['maya-santos', 'peter-john', 'alex-chen', 'jordan-taylor'],
          isFirstVisit: false,
        })
      );
    });
    await page.goto('/?e2e=1');
    await page.waitForSelector('#teamRoster', { state: 'visible', timeout: 10000 });
  });

  test.describe('Free Tier Experience', () => {
    test('should handle free tier localStorage state without errors', async ({ page }) => {
      await page.evaluate(() => {
        localStorage.setItem('ferni_conversation_count', '4');
        localStorage.setItem('ferni_subscription_tier', 'free');
      });

      await page.reload();
      await page.waitForSelector('#teamRoster', { state: 'visible', timeout: 10000 });
      await expect(page.locator('#connectBtn')).toBeVisible();
    });

    test('should render team members on free tier', async ({ page }) => {
      await page.evaluate(() => {
        localStorage.setItem('ferni_subscription_tier', 'free');
        localStorage.setItem(
          'ferni_team_unlock_state',
          JSON.stringify({
            unlockedMembers: ['ferni'],
            tier: 'free',
            timestamp: Date.now(),
          })
        );
      });

      await page.reload();
      await page.waitForSelector('.team-member', { timeout: 10000 });

      const members = page.locator('.team-member');
      expect(await members.count()).toBeGreaterThanOrEqual(1);
    });
  });

  test.describe('Upgrade Modal', () => {
    test('should display tier options and pricing when paywall is enabled', async ({ page }) => {
      await openUpgradeModal(page);

      const tierCards = page.locator('.subscription-modal .tier-card');
      expect(await tierCards.count()).toBeGreaterThanOrEqual(2);

      const prices = page.locator('.subscription-modal .tier-price');
      expect(await prices.count()).toBeGreaterThan(0);
      const firstPrice = await prices.first().textContent();
      expect(firstPrice).toMatch(/[$€£]|Free/i);
    });

    test('should close modal with escape key', async ({ page }) => {
      await openUpgradeModal(page);
      await expect(page.locator('.subscription-modal')).not.toHaveAttribute('inert', /.*/, {
        timeout: 5000,
      });
      await page.locator('.subscription-modal .subscription-close').focus();

      await page.keyboard.press('Escape');
      await expect(page.locator('.subscription-modal')).toHaveCount(0, { timeout: 5000 });
    });

    test('should close modal with close button', async ({ page }) => {
      await openUpgradeModal(page);

      const closeButton = page.locator('.subscription-modal .subscription-close');
      await expect(closeButton).toBeVisible();
      await closeButton.click();

      await expect(page.locator('.subscription-modal')).toHaveCount(0, { timeout: 5000 });
    });
  });

  test.describe('Tier Benefits', () => {
    test('should show unlocked team members on friend tier', async ({ page }) => {
      await page.evaluate(() => {
        localStorage.setItem('ferni_subscription_tier', 'friend');
        localStorage.setItem(
          'ferni_team_unlock_state',
          JSON.stringify({
            unlockedMembers: ['ferni', 'maya-santos', 'peter-john', 'alex-chen', 'jordan-taylor'],
            tier: 'friend',
            timestamp: Date.now(),
          })
        );
      });

      await page.reload();
      await page.waitForSelector('.team-member', { timeout: 10000 });

      const unlockedMembers = page.locator('.team-member:not(.team-member--locked)');
      expect(await unlockedMembers.count()).toBeGreaterThanOrEqual(4);
    });

    test('should load cleanly on partner tier', async ({ page }) => {
      await page.evaluate(() => {
        localStorage.setItem('ferni_subscription_tier', 'partner');
      });

      await page.reload();
      await page.waitForSelector('#teamRoster', { state: 'visible', timeout: 10000 });
      await expect(page.locator('#connectBtn')).toBeVisible();
    });
  });

  test.describe('Manage Subscription', () => {
    test('should open settings menu cleanly for subscribers', async ({ page }) => {
      await page.evaluate(() => {
        localStorage.setItem('ferni_subscription_tier', 'friend');
      });

      await page.reload();
      await page.waitForSelector('#teamRoster', { state: 'visible', timeout: 10000 });

      const settingsButton = page.locator('.settings-trigger');
      if (await settingsButton.isVisible()) {
        await settingsButton.click();
        await expect(page.locator('.settings-menu--visible')).toBeVisible();
      }
    });
  });
});

test.describe('Dev Mode Subscription Testing', () => {
  test('should enable dev mode with URL parameter', async ({ page }) => {
    await setupSubscriptionMocks(page, false);
    await page.goto('/?e2e=1&dev');
    await page.waitForSelector('#teamRoster', { state: 'visible', timeout: 10000 });
    await expect(page.locator('#connectBtn')).toBeVisible();
  });

  test('should handle dev shortcuts without errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await setupSubscriptionMocks(page, false);
    await page.goto('/?e2e=1&dev');
    await page.waitForSelector('#teamRoster', { state: 'visible', timeout: 10000 });

    await page.keyboard.press('Meta+Shift+U');
    await page.waitForTimeout(200);
    await page.keyboard.press('Meta+Shift+D');
    await page.waitForTimeout(200);

    expect(errors).toEqual([]);
  });
});
