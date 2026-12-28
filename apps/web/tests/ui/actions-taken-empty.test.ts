/**
 * "What I've Done for You" read "0 Calls, 0 Messages, 4 Kept" over "No actions yet"
 * (Our Story so far, app.ferni.ai, 2026-12-22). The empty line now shows only when
 * nothing at all is counted.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/services/firebase-auth.service.js', () => ({
  initAuth: vi.fn(async () => ({})),
  getAuthToken: vi.fn(async () => 'id-token'),
  getFirebaseUid: vi.fn(() => 'uid-1'),
  signOut: vi.fn(async () => undefined),
}));

await (await import('../../src/i18n/index.js')).initI18n();
const { buildActionsTaken } = await import('../../src/ui/visualizations/builders/actions-taken.js');
const { toActionsTakenData } =
  await import('../../src/ui/visualizations/builders/actions-taken-data.js');

const device = (type: 'mobile' | 'tablet') =>
  ({
    type,
    platform: 'web',
    width: type === 'mobile' ? 390 : 800,
    height: 800,
    prefersReducedMotion: true,
    isDarkMode: false,
  }) as never;

/** The /api/story/actions body seen on prod: four kept, nothing recent. */
const KEPT_ONLY = {
  recentCare: [],
  commitmentProgress: { kept: 4, pending: 5, total: 4 },
  totalActions: 0,
  summary: { callsMade: 0, messagesSent: 0, remindersKept: 0, commitmentsFulfilled: 4 },
};
const NOTHING = {
  recentCare: [],
  commitmentProgress: { kept: 0, pending: 0, total: 0 },
  totalActions: 0,
  summary: { callsMade: 0, messagesSent: 0, remindersKept: 0, commitmentsFulfilled: 0 },
};

function emptyLine(body: unknown, type: 'mobile' | 'tablet'): string | null {
  const container = document.createElement('div');
  buildActionsTaken(container, toActionsTakenData(body), device(type));
  return container.querySelector('.viz-empty')?.textContent ?? null;
}

describe("What I've Done for You", () => {
  it.each(['mobile', 'tablet'] as const)('%s: no "No actions yet" beside 4 kept', (type) => {
    expect(emptyLine(KEPT_ONLY, type)).toBeNull();
  });

  it.each(['mobile', 'tablet'] as const)('%s: says so when nothing is counted', (type) => {
    expect(emptyLine(NOTHING, type)).toBe('No actions yet');
  });
});
