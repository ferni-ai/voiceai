import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { apiGetMock } = vi.hoisted(() => ({
  apiGetMock: vi.fn(),
}));

vi.mock('../../src/utils/api.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/utils/api.js')>();
  return {
    ...actual,
    apiGet: apiGetMock,
  };
});

import {
  mountOnItDoneReportsSection,
  ON_IT_PANEL_STORAGE_KEY,
} from '../../src/ui/on-it-done-reports.ui.js';
import {
  KEEPSAKES_PANEL_STORAGE_KEY,
  mountKeepsakesSection,
} from '../../src/ui/keepsakes-panel.ui.js';
import { mountHubPanels } from '../../src/ui/hub-panels.ui.js';

describe('Wave 5 mounted superpowers in Your Day Hub & Our Story', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    apiGetMock.mockReset();
  });

  afterEach(() => {
    document.body.innerHTML = '';
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('skips /api/on-it when flag is off, mounts card when enabled, and no-ops on 404', async () => {
    const hub = document.createElement('div');
    document.body.appendChild(hub);

    expect(await mountOnItDoneReportsSection(hub)).toBe(false);
    expect(apiGetMock).not.toHaveBeenCalled();

    localStorage.setItem(ON_IT_PANEL_STORAGE_KEY, 'true');
    apiGetMock.mockResolvedValueOnce({ ok: false, status: 404 });
    expect(await mountOnItDoneReportsSection(hub)).toBe(false);
    expect(hub.querySelector('[data-testid="on-it-done-reports-card"]')).toBeNull();

    apiGetMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        ownerReports: {
          doneToday: [
            {
              key: 'r1',
              source: 'routine',
              headline: 'Booked dentist checkup',
              at: '2026-12-19T12:00:00Z',
              told: 'app',
            },
          ],
          needsYou: [
            {
              key: 'r2',
              source: 'errand',
              headline: 'Confirm Thursday flight window',
              at: '2026-12-19T13:00:00Z',
              told: null,
            },
          ],
        },
      },
    });
    expect(await mountOnItDoneReportsSection(hub)).toBe(true);
    expect(hub.querySelector('[data-testid="on-it-done-reports-card"]')?.textContent).toContain(
      'Booked dentist checkup'
    );
    expect(hub.querySelector('[data-testid="on-it-done-reports-card"]')?.textContent).toContain(
      'Confirm Thursday flight window'
    );
  });

  it('skips /api/keepsakes when flag is off and mounts Keepsakes cards & monthly letters when enabled', async () => {
    const story = document.createElement('div');
    document.body.appendChild(story);

    expect(await mountKeepsakesSection(story)).toBe(false);
    expect(apiGetMock).not.toHaveBeenCalled();

    localStorage.setItem(KEEPSAKES_PANEL_STORAGE_KEY, 'true');
    apiGetMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        cards: [
          {
            sessionId: 'sess-1',
            dateIso: '2026-12-19',
            title: 'Protecting deep work',
            whatWeNamed: 'Overcommitting in October',
            whatShifted: 'Chose one priority per morning',
            oneTinyStep: 'Block 9-11am tomorrow',
          },
        ],
        letters: [
          {
            userId: 'u-1',
            monthLabel: '2026-12',
            title: 'December: Steady Ground',
            paragraphs: ['You moved from urgency to deliberate pacing.'],
            evidenceCount: 5,
          },
        ],
      },
    });

    expect(await mountKeepsakesSection(story)).toBe(true);
    const panel = story.querySelector('[data-testid="keepsakes-panel"]');
    expect(panel?.textContent).toContain('Protecting deep work');
    expect(panel?.textContent).toContain('December: Steady Ground');
  });

  it('the hub mounts the on-it card through mountHubPanels, with no request while the flags are off', async () => {
    const hub = document.createElement('div');
    document.body.appendChild(hub);

    mountHubPanels(hub, {});
    await Promise.resolve();
    expect(apiGetMock).not.toHaveBeenCalled();

    localStorage.setItem(ON_IT_PANEL_STORAGE_KEY, 'true');
    apiGetMock.mockResolvedValueOnce({
      ok: true,
      status: 200,
      data: {
        ownerReports: {
          doneToday: [
            {
              key: 'r1',
              source: 'routine',
              headline: 'Booked dentist checkup',
              at: '2026-12-19T12:00:00Z',
              told: 'app',
            },
          ],
          needsYou: [],
        },
      },
    });
    mountHubPanels(hub, {});
    await vi.waitFor(() =>
      expect(hub.querySelector('[data-testid="on-it-done-reports-card"]')?.textContent).toContain(
        'Booked dentist checkup'
      )
    );
    expect(apiGetMock).toHaveBeenCalledTimes(1);
  });
});
