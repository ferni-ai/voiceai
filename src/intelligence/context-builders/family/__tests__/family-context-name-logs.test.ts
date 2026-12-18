/**
 * The family context builders log ids and counts, never a family member's or contact's name
 * (#4978). buildFamilyCheckinContext runs with no saved profile or messages using a fictional name.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const calls: Array<{ level: string; fields: unknown }> = [];
  return { calls };
});

vi.mock('../../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../utils/safe-logger.js')>();
  const record =
    (level: string) =>
    (fields: unknown): void => {
      h.calls.push({ level, fields });
    };
  const logger = {
    trace: record('trace'),
    debug: record('debug'),
    info: record('info'),
    warn: record('warn'),
    error: record('error'),
    fatal: record('fatal'),
    child: () => logger,
  };
  return { ...real, createLogger: () => logger, getLogger: () => logger };
});
vi.mock('../../../../memory/profile-store.js', () => ({
  getProfileStore: async () => ({ getProfile: async () => null }),
}));
vi.mock('../../../../services/family/family-context-sharing.js', () => ({
  getPendingContexts: async () => [],
  getEmotionalStateSummary: async () => null,
}));
vi.mock('../../../../services/family/family-messages.js', () => ({
  getMessagesByIdentity: async () => [],
}));

const { buildFamilyCheckinContext } = await import('../family-wellbeing-context.js');

const NAME = 'Odessa Brightwater';

beforeEach(() => {
  h.calls.length = 0;
});

function expectNoName(): void {
  expect(h.calls.length).toBeGreaterThan(0);
  for (const c of h.calls) expect(JSON.stringify(c.fields)).not.toContain(NAME);
}

const logged = (fields: object): void =>
  expect(h.calls.map((c) => c.fields)).toContainEqual(expect.objectContaining(fields));

describe('family context builders: no family member name in their logs (#4978)', () => {
  it('building a check-in context logs the schedule id, never the family member', async () => {
    await buildFamilyCheckinContext(
      {
        id: 'sched-1',
        sponsorUserId: 'riley-test-01',
        sponsoredIdentityId: 'identity-1',
        familyMemberName: NAME,
        relationship: 'grandmother',
      } as never,
      { id: 'identity-1', displayName: NAME } as never,
      []
    ).catch(() => undefined); // only the logs matter here
    logged({ scheduleId: 'sched-1', recentCallCount: 0 });
    expectNoName();
  });
});
