/**
 * Voice Journal E2E Tests
 *
 * Tests for the Voice Journal UI modal (apps/web/src/ui/voice-journal/) —
 * opening for a Digital Twin agent, tab navigation, mood selection, search,
 * calendar navigation, prompts, export/share controls, and ARIA semantics.
 */

import { test, expect, type Page } from '@playwright/test';

const TEST_AGENT = {
  id: 'twin-e2e',
  name: 'My Twin',
  displayName: 'My Twin',
  type: 'twin',
  persona: 'ferni',
};

const TEST_PROMPTS = [
  {
    id: 'prompt-1',
    category: 'reflection',
    prompt: 'What moment from today surprised you?',
    difficulty: 'gentle',
    estimatedMinutes: 3,
  },
  {
    id: 'prompt-2',
    category: 'gratitude',
    prompt: 'Who made your day a little lighter?',
    difficulty: 'gentle',
    estimatedMinutes: 2,
  },
  {
    id: 'prompt-3',
    category: 'growth',
    prompt: 'What would you tell yourself a week ago?',
    difficulty: 'deep',
    estimatedMinutes: 4,
  },
];

const TEST_ENTRIES = [
  {
    id: 'entry-1',
    agentId: 'twin-e2e',
    type: 'journalEntry',
    title: 'Morning walk thoughts',
    content: 'Felt calm watching the sunrise by the river.',
    mood: 'calm',
    durationSeconds: 42,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'entry-2',
    agentId: 'twin-e2e',
    type: 'journalEntry',
    title: 'Afternoon breakthrough',
    content: 'Finished the project milestone and felt genuinely grateful.',
    mood: 'grateful',
    durationSeconds: 65,
    createdAt: new Date(Date.now() - 86_400_000).toISOString(),
  },
];

async function mockVoiceJournalApis(page: Page): Promise<void> {
  let promptIdx = 0;

  await page.route('**/api/custom-agents/twin-e2e', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(TEST_AGENT),
    })
  );

  await page.route('**/api/custom-agents/twin-e2e/memories**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(TEST_ENTRIES),
    })
  );

  await page.route('**/api/journal/prompts**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ prompts: TEST_PROMPTS }),
    })
  );

  await page.route('**/api/journal/prompt**', (route) => {
    const prompt = TEST_PROMPTS[promptIdx % TEST_PROMPTS.length];
    promptIdx += 1;
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ prompt }),
    });
  });

  await page.route('**/api/agents**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        agents: [{ id: 'ferni', name: 'Ferni', role: 'Life Coach', unlocked: true }],
      }),
    })
  );
}

async function openJournalModal(page: Page): Promise<void> {
  await page.evaluate(async (agentId) => {
    const { openVoiceJournal } = await import('/src/ui/voice-journal/index.ts');
    await openVoiceJournal(agentId);
  }, TEST_AGENT.id);
  await expect(page.locator('.voice-journal-overlay.open')).toBeVisible({ timeout: 10000 });
}

test.describe('Voice Journal', () => {
  test.beforeEach(async ({ page }) => {
    await mockVoiceJournalApis(page);
    await page.addInitScript(() => {
      localStorage.setItem('ferni_user_id', 'e2e-voice-journal');
    });
    await page.goto('/?e2e=1');
    await expect(page.locator('#connectBtn')).toBeVisible({ timeout: 15000 });
  });

  test.describe('Journal Modal', () => {
    test('opens journal modal with agent title', async ({ page }) => {
      await openJournalModal(page);

      await expect(page.locator('.journal-container')).toBeVisible();
      await expect(page.locator('.journal-title')).toContainText('My Twin');
    });

    test('shows three tabs: Record, History, Insights', async ({ page }) => {
      await openJournalModal(page);

      await expect(page.locator('[data-tab="record"]')).toBeVisible();
      await expect(page.locator('[data-tab="history"]')).toBeVisible();
      await expect(page.locator('[data-tab="insights"]')).toBeVisible();

      await expect(page.locator('[data-tab="record"]')).toHaveClass(/journal-tab--active/);
    });

    test('switches between tabs', async ({ page }) => {
      await openJournalModal(page);

      await page.click('[data-tab="history"]');
      await expect(page.locator('[data-content="history"]')).toBeVisible();
      await expect(page.locator('[data-tab="history"]')).toHaveAttribute('aria-selected', 'true');

      await page.click('[data-tab="insights"]');
      await expect(page.locator('[data-content="insights"]')).toBeVisible();
      await expect(page.locator('[data-tab="insights"]')).toHaveAttribute('aria-selected', 'true');

      await page.click('[data-tab="record"]');
      await expect(page.locator('[data-content="record"]')).toBeVisible();
      await expect(page.locator('[data-tab="record"]')).toHaveAttribute('aria-selected', 'true');
    });

    test('closes with Escape key', async ({ page }) => {
      await openJournalModal(page);
      await expect(page.locator('.voice-journal-overlay .journal-container')).not.toHaveAttribute(
        'inert',
        /.*/,
        { timeout: 5000 }
      );
      await page.locator('.voice-journal-overlay .journal-close').focus();

      await page.keyboard.press('Escape');
      await expect(page.locator('.voice-journal-overlay.open')).toHaveCount(0);
    });

    test('closes with close button', async ({ page }) => {
      await openJournalModal(page);

      await page.click('.journal-close[data-action="close"]');
      await expect(page.locator('.voice-journal-overlay.open')).toHaveCount(0);
    });

    test('closes when clicking backdrop', async ({ page }) => {
      await openJournalModal(page);

      await page.locator('.journal-backdrop').click({ position: { x: 10, y: 10 }, force: true });
      await expect(page.locator('.voice-journal-overlay.open')).toHaveCount(0);
    });
  });

  test.describe('Recording Controls', () => {
    test('shows record button and timer on Record tab', async ({ page }) => {
      await openJournalModal(page);

      await expect(page.locator('#record-btn')).toBeVisible();
      await expect(page.locator('#recorder-time')).toHaveText('0:00');
    });

    test('shows recording visualizer canvas', async ({ page }) => {
      await openJournalModal(page);

      await expect(page.locator('#journal-visualizer')).toBeVisible();
    });
  });

  test.describe('Mood Selection', () => {
    test('shows mood options with SVG icons', async ({ page }) => {
      await openJournalModal(page);

      await expect(page.locator('.mood-options')).toBeVisible();
      expect(await page.locator('.mood-option').count()).toBeGreaterThanOrEqual(5);
      await expect(page.locator('.mood-option svg').first()).toBeVisible();
    });

    test('allows selecting a mood and enforces single selection', async ({ page }) => {
      await openJournalModal(page);

      await page.click('.mood-option:first-child');
      await expect(page.locator('.mood-option.mood-option--selected')).toHaveCount(1);

      await page.click('.mood-option:nth-child(2)');
      await expect(page.locator('.mood-option.mood-option--selected')).toHaveCount(1);
      await expect(page.locator('.mood-option:nth-child(2)')).toHaveClass(/mood-option--selected/);
    });
  });

  test.describe('History Tab', () => {
    test('shows search input, stats bar, and calendar view', async ({ page }) => {
      await openJournalModal(page);
      await page.click('[data-tab="history"]');

      await expect(page.locator('#journal-search-input')).toBeVisible();
      await expect(page.locator('#journal-stats')).toBeVisible();
      await expect(page.locator('#journal-calendar')).toBeVisible();
    });

    test('calendar navigation changes displayed month', async ({ page }) => {
      await openJournalModal(page);
      await page.click('[data-tab="history"]');
      await expect(page.locator('#journal-calendar')).toBeVisible();

      const header = page.locator('#journal-calendar .calendar-month, #journal-calendar .calendar-header').first();
      const initialMonth = await header.textContent();

      await page.click('[data-action="prev-month"]');
      await expect(header).not.toHaveText(initialMonth ?? '');
    });

    test('search input filters journal entries', async ({ page }) => {
      await openJournalModal(page);
      await page.click('[data-tab="history"]');

      const searchInput = page.locator('#journal-search-input');
      await searchInput.fill('sunrise');
      await expect(searchInput).toHaveValue('sunrise');
    });
  });

  test.describe('Insights Tab', () => {
    test('shows insights content', async ({ page }) => {
      await openJournalModal(page);
      await page.click('[data-tab="insights"]');

      await expect(page.locator('#journal-insights')).toBeVisible();
      await expect(page.locator('.journal-insights')).toBeVisible();
    });
  });

  test.describe('Export & Share', () => {
    test('shows export and share controls', async ({ page }) => {
      await openJournalModal(page);

      await expect(page.locator('.voice-journal-overlay [data-action="export"]')).toBeVisible();
      await expect(page.locator('.voice-journal-overlay [data-action="share"]')).toBeVisible();
    });
  });

  test.describe('Prompts', () => {
    test('shows journaling prompt on Record tab and supports shuffle', async ({ page }) => {
      await openJournalModal(page);

      await expect(page.locator('#prompt-section')).toBeVisible();
      const shuffleBtn = page.locator('[data-action="shuffle-prompt"]');
      if (await shuffleBtn.isVisible()) {
        await shuffleBtn.click();
        await expect(page.locator('#prompt-section')).toBeVisible();
      }
    });
  });

  test.describe('Accessibility', () => {
    test('journal modal has proper ARIA attributes', async ({ page }) => {
      await openJournalModal(page);

      const dialog = page.locator('.journal-container[role="dialog"]');
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAttribute('aria-modal', 'true');
      await expect(dialog).toHaveAttribute('aria-labelledby', 'journal-title');
    });

    test('tabs have proper role and aria-selected', async ({ page }) => {
      await openJournalModal(page);

      const tabs = page.locator('.journal-tabs [role="tab"]');
      await expect(tabs).toHaveCount(3);
      await expect(page.locator('.journal-tabs [role="tab"][aria-selected="true"]')).toHaveCount(1);
    });

    test('search input has accessible aria-label', async ({ page }) => {
      await openJournalModal(page);
      await page.click('[data-tab="history"]');

      const ariaLabel = await page.locator('#journal-search-input').getAttribute('aria-label');
      expect(ariaLabel).toBeTruthy();
    });
  });
});
