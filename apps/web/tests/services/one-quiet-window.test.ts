/**
 * Quiet hours are one window, the one saved in How I reach you. A notification
 * shown in the browser (a milestone, say) used to follow its own window kept in
 * localStorage (default 22:00-08:00), which nothing could change any more.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  apiGet: vi.fn(),
  apiPost: vi.fn(),
  shown: [] as string[],
}));

vi.mock('../../src/utils/api.js', () => ({ apiGet: mocks.apiGet, apiPost: mocks.apiPost }));

const saved = (start: string, end: string) =>
  mocks.apiGet.mockResolvedValue({
    ok: true,
    data: { success: true, preferences: { quietHoursStart: start, quietHoursEnd: end } },
  });

const at = (hhmm: string) => {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  vi.setSystemTime(new Date(2026, 11, 22, h, m));
};

async function notify(): Promise<boolean> {
  mocks.shown.length = 0;
  const { showNotification } = await import('../../src/services/push-notifications.service.js');
  await showNotification({ id: 'm1', type: 'streak_milestone', title: 'Week one', body: 'Seven days' });
  return mocks.shown.length === 1;
}

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.stubGlobal(
    'Notification',
    Object.assign(
      function Fake(this: { onclick: unknown }, title: string) {
        mocks.shown.push(title);
        this.onclick = null;
      },
      { permission: 'granted' }
    )
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('one quiet-hours window', () => {
  it('shows a notification inside the old local window but outside the saved one', async () => {
    saved('23:00', '07:00');
    at('22:30'); // the old local default (22:00-08:00) held this
    expect(await notify()).toBe(true);
  });

  it('holds a notification inside the saved window', async () => {
    saved('23:00', '07:00');
    at('23:30');
    expect(await notify()).toBe(false);
  });

  it('ignores a window left in localStorage by the old panel', async () => {
    localStorage.setItem(
      'ferni:notification-prefs',
      JSON.stringify({ enabled: true, streakMilestones: true, quietHoursStart: '00:00', quietHoursEnd: '23:59' })
    );
    saved('23:00', '07:00');
    at('12:00');
    expect(await notify()).toBe(true);
  });

  it('with no saved window, or no answer, nothing is held', async () => {
    mocks.apiGet.mockResolvedValue({ ok: false, status: 500 });
    at('03:00');
    expect(await notify()).toBe(true);
  });
});
