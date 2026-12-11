/**
 * A family check-in schedule whose number Ferni won't dial fails without logging the number
 * (#5117): the check-in job and the scheduled job that logs its whole result. The refusal
 * reason comes from checkDialableNumber and holds no digits from the number.
 */
import type { ServerResponse } from 'http';

import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  calls: [] as Array<{ level: string; fields: unknown; msg?: string }>,
  schedule: {
    id: 'sched-1',
    sponsorUserId: 'riley-test-01',
    sponsoredIdentityId: 'identity-1',
    familyMemberName: 'Grandma',
    relationship: 'grandmother',
    phoneNumber: '',
    maxDurationMinutes: 10,
  },
}));

vi.mock('../../../utils/safe-logger.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../utils/safe-logger.js')>();
  const record =
    (level: string) =>
    (fields: unknown, msg?: string): void => {
      h.calls.push({ level, fields, msg });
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
  return { ...real, createLogger: () => logger };
});
// The consent gate and call hours have their own tests; here the call may go ahead now.
vi.mock('../family-call-consent.js', () => ({
  familyCheckinCallsOn: () => true,
  familyCallBlockReason: async () => null,
}));
vi.mock('../checkin-call-hours.js', () => ({ deferredOutsideCallHours: async () => false }));
vi.mock('../../stores/family-call-consent-store.js', () => ({
  createFamilyConsentStore: () => ({}),
}));
vi.mock('../../outreach/call-retry.js', () => ({ isCallOptedOut: async () => false }));
vi.mock('../checkin-schedule-advance.js', () => ({ advanceScheduleAfterDial: async () => {} }));
vi.mock('../proactive-family-checkin.js', () => ({
  getDueSchedules: vi.fn(async () => [h.schedule]),
  getCheckinSchedule: vi.fn(),
  getRecentCallRecords: vi.fn(async () => []),
  createCallRecord: vi.fn(async () => ({ id: 'call-1' })),
  completeCallRecord: vi.fn(async () => {}),
}));

const { handleFamilyCheckinCalls } = await import('../../../api/scheduled-jobs/outreach-jobs.js');

/** The number's ten digits in order, with any punctuation between them. */
const spelled = (digits: string): RegExp => new RegExp(digits.split('').join('[^\\d"]*'));

beforeEach(() => {
  h.calls.length = 0;
});

describe('a family check-in to a number Ferni will not dial', () => {
  for (const [kind, phone, digits] of [
    ['premium-rate', '1-900-555-0142', '9005550142'],
    ['malformed', '555-0142', '5550142'],
  ] as const) {
    it(`a ${kind} number fails, and no log line carries it`, async () => {
      h.schedule.phoneNumber = phone;
      const res = { writeHead: vi.fn(), end: vi.fn() };
      await handleFamilyCheckinCalls(res as unknown as ServerResponse);

      const done = h.calls.find((c) => c.msg === 'Family check-in calls job completed');
      expect(done?.fields).toEqual(expect.objectContaining({ callsFailed: 1 }));
      expect(h.calls.length).toBeGreaterThan(1);
      for (const c of h.calls) expect(JSON.stringify(c)).not.toMatch(spelled(digits));
    });
  }
});
