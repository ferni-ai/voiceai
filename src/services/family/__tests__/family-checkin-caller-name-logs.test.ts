/**
 * The family check-in job logs the schedule and call ids, never the family member's name, and its
 * result (logged whole by the scheduled job) names a failed schedule by id (#4978).
 * runFamilyCheckinJob runs for real over one due schedule with a fictional name: dialled through
 * LiveKit SIP, through Twilio, and with no way to dial.
 */
import type { ServerResponse } from 'http';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const name = 'Odessa Brightwater';
  const schedule = {
    id: 'sched-1',
    sponsorUserId: 'riley-test-01',
    sponsoredIdentityId: 'identity-1',
    familyMemberName: name,
    relationship: 'grandmother',
    phoneNumber: '8015550100',
    maxDurationMinutes: 10,
  };
  return { calls: [] as Array<{ level: string; fields: unknown; msg?: string }>, name, schedule };
});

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
// The scheduled job's own stores; the consent gate above already lets the call go ahead.
vi.mock('../../stores/family-call-consent-store.js', () => ({
  createFamilyConsentStore: () => ({}),
}));
vi.mock('../../outreach/call-retry.js', () => ({ isCallOptedOut: async () => false }));
vi.mock('../checkin-schedule-advance.js', () => ({ advanceScheduleAfterDial: async () => {} }));
vi.mock('node:timers/promises', () => ({ setTimeout: async () => {} }));
vi.mock('livekit-server-sdk', () => ({
  RoomServiceClient: class {
    createRoom = vi.fn(async () => ({}));
  },
  AgentDispatchClient: class {
    createDispatch = vi.fn(async () => ({}));
  },
  SipClient: class {
    createSipParticipant = vi.fn(async () => ({ participantId: 'PA_1' }));
  },
}));

vi.mock('../proactive-family-checkin.js', () => ({
  getDueSchedules: vi.fn(async () => [h.schedule]),
  getCheckinSchedule: vi.fn(),
  getRecentCallRecords: vi.fn(async () => []),
  createCallRecord: vi.fn(async () => ({ id: 'call-1' })),
  completeCallRecord: vi.fn(async () => {}),
}));
vi.mock('../../identity/sponsored-identity.js', () => ({
  getSponsoredIdentity: vi.fn(async () => ({ sponsorUserId: 'riley-test-01' })),
}));
vi.mock('../../../intelligence/context-builders/family/family-wellbeing-context.js', () => ({
  buildFamilyCheckinContext: vi.fn(async () => ({
    sponsorName: 'Riley',
    openingLine: 'Hi there.',
  })),
  generateFamilyCheckinSystemPrompt: vi.fn(() => 'Check in.'),
}));

const { runFamilyCheckinJob } = await import('../family-checkin-caller.js');
const { handleFamilyCheckinCalls } = await import('../../../api/scheduled-jobs/outreach-jobs.js');

const NAME = h.name;

const DIAL_ENV = [
  'SIP_TRUNK_ID',
  'LIVEKIT_URL',
  'LIVEKIT_API_KEY',
  'LIVEKIT_API_SECRET',
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_PHONE_NUMBER',
  'NODE_ENV',
];
let prior: Record<string, string | undefined> = {};

beforeEach(() => {
  h.calls.length = 0;
  prior = Object.fromEntries(DIAL_ENV.map((k) => [k, process.env[k]]));
  for (const k of DIAL_ENV) delete process.env[k];
});
afterEach(() => {
  for (const [k, v] of Object.entries(prior)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  vi.unstubAllGlobals();
});

function expectNoName(): void {
  expect(h.calls.length).toBeGreaterThan(0);
  for (const c of h.calls) expect(JSON.stringify(c.fields)).not.toContain(NAME);
}

const logged = (fields: object): void =>
  expect(h.calls.map((c) => c.fields)).toContainEqual(expect.objectContaining(fields));

describe('family check-in job: no family member name in its logs (#4978)', () => {
  it('a call dialled through LiveKit SIP logs its ids, never the name', async () => {
    Object.assign(process.env, {
      SIP_TRUNK_ID: 'ST_1',
      LIVEKIT_URL: 'wss://lk.test',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'not-a-secret',
    });
    const result = await runFamilyCheckinJob();
    expect(result.callsSucceeded).toBe(1);
    logged({ scheduleId: 'sched-1', callId: 'call-1' });
    logged({ callId: 'call-1', sipParticipantId: 'PA_1' });
    expectNoName();
  });

  it('a call dialled through Twilio logs its ids, never the name', async () => {
    Object.assign(process.env, {
      TWILIO_ACCOUNT_SID: 'AC_test',
      TWILIO_AUTH_TOKEN: 'not-a-token',
      TWILIO_PHONE_NUMBER: '+18015550199',
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ sid: 'CA_1' }), { status: 201 }))
    );
    const result = await runFamilyCheckinJob();
    expect(result.callsSucceeded).toBe(1);
    logged({ callId: 'call-1', twilioSid: 'CA_1' });
    expectNoName();
  });

  it('a call that cannot be dialled is logged and reported by schedule id, never by name', async () => {
    const result = await runFamilyCheckinJob();
    expect(result.callsFailed).toBe(1);
    expect(result.errors).toEqual(['sched-1: Outbound calling not configured']);
    logged({ scheduleId: 'sched-1', error: 'Outbound calling not configured' });
    expectNoName();
  });

  it('the scheduled job logs the whole result, and it names the failed schedule by id', async () => {
    const res = { writeHead: vi.fn(), end: vi.fn() };
    await handleFamilyCheckinCalls(res as unknown as ServerResponse);

    expect(res.writeHead).toHaveBeenCalledWith(200, expect.anything());
    const done = h.calls.find((c) => c.msg === 'Family check-in calls job completed');
    expect(done?.fields).toEqual(
      expect.objectContaining({
        callsFailed: 1,
        errors: ['sched-1: Outbound calling not configured'],
      })
    );
    expectNoName();
  });
});
