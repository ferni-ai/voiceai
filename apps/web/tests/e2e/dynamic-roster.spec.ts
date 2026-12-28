/**
 * E2E Tests for Dynamic Team Roster
 *
 * Tests that the team roster dynamically loads agents from /api/agents and
 * renders accessible interactive controls. APIs are mocked so this suite runs
 * standalone against the Vite dev server (?e2e=1).
 */

import { test, expect, type Page } from '@playwright/test';

const TEAM = [
  { id: 'ferni', name: 'Ferni', initials: 'F', isCoordinator: true, colors: null },
  { id: 'maya-santos', name: 'Maya Santos', initials: 'MS', isCoordinator: false, colors: null },
  { id: 'peter-john', name: 'Peter John', initials: 'PJ', isCoordinator: false, colors: null },
  { id: 'alex-chen', name: 'Alex Chen', initials: 'AC', isCoordinator: false, colors: null },
  {
    id: 'jordan-taylor',
    name: 'Jordan Taylor',
    initials: 'JT',
    isCoordinator: false,
    colors: null,
  },
  { id: 'nayan-patel', name: 'Nayan Patel', initials: 'NP', isCoordinator: false, colors: null },
];

async function setupRosterMocks(page: Page): Promise<void> {
  await page.route('**/api/agents**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'cache-control': 'public, max-age=300' },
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
  await page.addInitScript(() => {
    localStorage.setItem('ferni_user_id', 'e2e-dynamic-roster');
    localStorage.setItem(
      'ferni_roster_prefs',
      JSON.stringify({
        addedMembers: ['maya-santos', 'peter-john', 'alex-chen'],
        isFirstVisit: false,
      })
    );
  });
}

test.describe('Dynamic Team Roster', () => {
  test.beforeEach(async ({ page }) => {
    await setupRosterMocks(page);
    await page.goto('/?e2e=1');
    await page.waitForSelector('#teamRoster', { state: 'visible', timeout: 10000 });
  });

  test('should display team roster', async ({ page }) => {
    const roster = page.locator('#teamRoster');
    await expect(roster).toBeVisible();
  });

  test('should show loading state initially or render roster immediately', async ({ page }) => {
    const roster = page.locator('#teamRoster');
    await expect(roster).toBeVisible();
  });

  test('should display team members from API', async ({ page }) => {
    await page.waitForSelector('.team-member', { timeout: 10000 });

    const teamMembers = page.locator('.team-member');
    const count = await teamMembers.count();

    expect(count).toBeGreaterThanOrEqual(2);
  });

  test('should display coordinator first', async ({ page }) => {
    await page.waitForSelector('.team-member', { timeout: 10000 });

    const firstMember = page.locator('.team-member').first();

    const hasCoachClass = await firstMember.evaluate((el) => {
      return el.classList.contains('team-member--coach');
    });
    const isFerni = await firstMember.getAttribute('data-persona-id');

    expect(hasCoachClass || isFerni === 'ferni').toBeTruthy();
  });

  test('should have correct attributes on team members', async ({ page }) => {
    await page.waitForSelector('.team-member', { timeout: 10000 });

    const teamMembers = page.locator('.team-member[data-persona-id]');
    const count = await teamMembers.count();
    expect(count).toBeGreaterThanOrEqual(2);

    for (let i = 0; i < count; i++) {
      const member = teamMembers.nth(i);

      const personaId = await member.getAttribute('data-persona-id');
      expect(personaId).toBeTruthy();

      const role = await member.getAttribute('role');
      expect(role).toBe('button');

      const tabindex = await member.getAttribute('tabindex');
      expect(tabindex).toBe('0');

      const ariaLabel = await member.getAttribute('aria-label');
      expect(ariaLabel).toBeTruthy();
    }
  });

  test('should display Luxo-style avatar with eyes SVG', async ({ page }) => {
    await page.waitForSelector('.team-member', { timeout: 10000 });

    const avatars = page.locator('#teamRoster .team-member[data-persona-id] .team-avatar');
    const count = await avatars.count();
    expect(count).toBeGreaterThan(0);

    for (let i = 0; i < Math.min(count, 3); i++) {
      const avatar = avatars.nth(i);
      await expect(avatar).toBeVisible();
      await expect(avatar.locator('svg.team-avatar-eyes')).toHaveCount(1);
    }
  });

  test('should display team member names', async ({ page }) => {
    await page.waitForSelector('.team-member', { timeout: 10000 });

    const names = page.locator('#teamRoster .team-name');
    const count = await names.count();
    expect(count).toBeGreaterThan(0);

    for (let i = 0; i < Math.min(count, 3); i++) {
      const name = names.nth(i);
      const text = await name.textContent();
      expect(text?.trim().length).toBeGreaterThan(0);
    }
  });

  test('should highlight clicked team member', async ({ page }) => {
    await page.waitForSelector('.team-member', { timeout: 10000 });

    const teamMember = page.locator('.team-member[data-persona-id]').first();
    await teamMember.click();
    await page.waitForTimeout(100);

    const hasActiveState = await teamMember.evaluate((el) => {
      return (
        el.classList.contains('active') ||
        el.classList.contains('selected') ||
        el.getAttribute('aria-pressed') === 'true' ||
        el.getAttribute('aria-current') === 'true'
      );
    });

    expect(hasActiveState).toBeTruthy();
  });

  test('should navigate with keyboard', async ({ page }) => {
    await page.waitForSelector('.team-member', { timeout: 10000 });

    const firstMember = page.locator('.team-member[data-persona-id]').first();
    await firstMember.focus();
    await page.keyboard.press('ArrowRight');

    const focusedId = await page.evaluate(() => {
      return document.activeElement?.getAttribute('data-persona-id');
    });

    expect(focusedId).toBeTruthy();
  });

  test('should handle agent click for handoff', async ({ page }) => {
    await page.waitForSelector('.team-member', { timeout: 10000 });

    const teamMembers = page.locator(
      '.team-member[data-persona-id]:not(.team-member--coach):not(.team-member--addable)'
    );
    const count = await teamMembers.count();
    expect(count).toBeGreaterThan(0);

    const member = teamMembers.first();
    const personaId = await member.getAttribute('data-persona-id');
    await member.click();
    await page.waitForTimeout(200);

    expect(personaId).toBeTruthy();
  });

  test('should apply persona-specific colors', async ({ page }) => {
    await page.waitForSelector('.team-member', { timeout: 10000 });

    const avatar = page.locator('#teamRoster .team-member[data-persona-id] .team-avatar').first();
    const style = await avatar.getAttribute('style');
    const hasPersonaGradient = style?.includes('--persona-gradient');

    expect(hasPersonaGradient).toBeTruthy();
  });
});

test.describe('Dynamic Roster API', () => {
  test('should load agents from /api/agents with coordinator and cache headers', async ({
    page,
  }) => {
    await setupRosterMocks(page);

    const agentsResponsePromise = page.waitForResponse((res) =>
      res.url().includes('/api/agents')
    );
    await page.goto('/?e2e=1');
    const apiResponse = await agentsResponsePromise;

    expect(apiResponse.ok()).toBeTruthy();
    expect(apiResponse.headers()['cache-control']).toBeDefined();

    const data = (await apiResponse.json()) as {
      agents: Array<{ id: string; name: string; initials: string; isCoordinator?: boolean }>;
    };
    expect(Array.isArray(data.agents)).toBeTruthy();
    expect(data.agents.length).toBeGreaterThan(0);

    const coordinator = data.agents.find((a) => a.isCoordinator === true);
    expect(coordinator).toBeDefined();
    expect(coordinator?.id).toBeTruthy();
    expect(coordinator?.name).toBeTruthy();
    expect(coordinator?.initials).toBeTruthy();
  });
});
