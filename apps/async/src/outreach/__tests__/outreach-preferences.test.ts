/**
 * Async Outreach Preferences, Quiet Hours, History Path & Subscription Tier Query Tests
 */
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server.js';
import type { ChannelTransport, OutreachTrigger, WorkerConfig } from '../../types.js';
import { runDailyOutreachJob } from '../daily-outreach-runner.js';
import { fulfillDeliveryIntent, getQuietHoursRemainingMinutes } from '../delivery-adapter.js';
import { processTrigger } from '../processor.js';

function makeTrigger(overrides: Partial<OutreachTrigger> = {}): OutreachTrigger {
  return {
    id: 'trig-1',
    userId: 'user-1',
    type: 'gentle_nudge',
    priority: 'medium',
    reason: 'Checking in',
    createdAt: new Date(),
    status: 'pending',
    ...overrides,
  };
}

function makeMockDb(options: {
  userData?: Record<string, unknown>;
  triggerData?: Record<string, unknown>;
  recentHistoryCount?: number;
  onHistoryPath?: (path: string) => void;
}) {
  const triggerUpdates: Array<Record<string, unknown>> = [];
  const triggerSets: Array<Record<string, unknown>> = [];

  const db = {
    collection: (name: string) => ({
      doc: (id: string) => {
        if (name === 'bogle_users') {
          return {
            get: async () => ({
              exists: Boolean(options.userData),
              data: () => options.userData,
            }),
            collection: (sub: string) => ({
              where: () => ({
                count: () => ({
                  get: async () => {
                    options.onHistoryPath?.(`${name}/${id}/${sub}`);
                    return { data: () => ({ count: options.recentHistoryCount ?? 0 }) };
                  },
                }),
              }),
            }),
          };
        }
        return {
          get: async () => ({
            exists: Boolean(options.triggerData),
            data: () => options.triggerData,
          }),
          update: async (data: Record<string, unknown>) => {
            triggerUpdates.push(data);
          },
          set: async (data: Record<string, unknown>) => {
            triggerSets.push(data);
          },
        };
      },
    }),
  };

  return { db, triggerUpdates, triggerSets };
}

describe('apps/async outreach preference enforcement', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('honors saved quietHours: { start, end } in user timezone', () => {
    // 2026-06-15T19:30:00Z is 15:30 in America/New_York (EDT, UTC-4)
    const now = new Date('2026-06-15T19:30:00Z');
    const quietMin = getQuietHoursRemainingMinutes(
      {
        outreachPreferences: {
          timezone: 'America/New_York',
          quietHours: { enabled: true, start: '15:00', end: '17:00' },
        },
      },
      now
    );
    expect(quietMin).toBe(90);

    // Same timestamp is NOT quiet when quietHours.enabled === false
    const disabledMin = getQuietHoursRemainingMinutes(
      {
        outreachPreferences: {
          timezone: 'America/New_York',
          quietHours: { enabled: false, start: '15:00', end: '17:00' },
        },
      },
      now
    );
    expect(disabledMin).toBe(0);
  });

  it('delivery-adapter blocks outreachPreferences.enabled=false, pauseUntil>now, and disallowed channels', async () => {
    const transport: ChannelTransport = { send: vi.fn() };

    const disabledMock = makeMockDb({
      userData: {
        phone: '+15551112222',
        outreachPreferences: { enabled: false },
      },
    });
    const res1 = await fulfillDeliveryIntent(
      { db: disabledMock.db as never, projectId: 'test', dryRun: false, transport },
      makeTrigger({ id: 't-disabled' }),
      { shouldDeliver: true, channel: 'sms', delayMinutes: 0, reason: 'ok' }
    );
    expect(res1.status).toBe('skipped');
    expect(res1.reason).toContain('disabled');
    expect(transport.send).not.toHaveBeenCalled();

    const pausedMock = makeMockDb({
      userData: {
        phone: '+15551112222',
        outreachPreferences: { pauseUntil: new Date(Date.now() + 3_600_000).toISOString() },
      },
    });
    const res2 = await fulfillDeliveryIntent(
      { db: pausedMock.db as never, projectId: 'test', dryRun: false, transport },
      makeTrigger({ id: 't-paused' }),
      { shouldDeliver: true, channel: 'sms', delayMinutes: 0, reason: 'ok' }
    );
    expect(res2.status).toBe('skipped');
    expect(res2.reason).toContain('paused');
    expect(transport.send).not.toHaveBeenCalled();

    const channelMock = makeMockDb({
      userData: {
        phone: '+15551112222',
        outreachPreferences: { enabled: true, allowedChannels: ['email'] },
      },
    });
    const res3 = await fulfillDeliveryIntent(
      { db: channelMock.db as never, projectId: 'test', dryRun: false, transport },
      makeTrigger({ id: 't-chan' }),
      { shouldDeliver: true, channel: 'sms', delayMinutes: 0, reason: 'ok' }
    );
    expect(res3.status).toBe('skipped');
    expect(res3.reason).toContain('not permitted');
    expect(transport.send).not.toHaveBeenCalled();
  });

  it('daily-outreach-runner skips disabled, opted-out, paused, and quiet-hours users and uses allowed channels', async () => {
    // 2026-06-15T18:00:00Z = 14:00 EDT (not quiet under default 22-8, quiet under custom 13:00-15:00)
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T18:00:00Z'));

    const { db, triggerSets } = makeMockDb({ triggerData: undefined });
    const result = await runDailyOutreachJob({
      db: db as never,
      dryRun: false,
      getUserProfiles: async () => [
        { id: 'u-disabled', timezone: 'America/New_York', outreachPreferences: { enabled: false } },
        { id: 'u-optout', timezone: 'America/New_York', outreachOptOut: true },
        {
          id: 'u-paused',
          timezone: 'America/New_York',
          pauseUntil: new Date('2026-06-16T00:00:00Z').toISOString(),
        },
        {
          id: 'u-quiet',
          timezone: 'America/New_York',
          outreachPreferences: { quietHours: { enabled: true, start: '13:00', end: '15:00' } },
        },
        {
          id: 'u-ok',
          timezone: 'America/New_York',
          outreachPreferences: { enabled: true, channels: ['sms', 'email'] },
        },
      ],
    });

    expect(result.usersEvaluated).toBe(5);
    expect(result.triggersEnqueued).toBe(1);
    expect(triggerSets).toHaveLength(1);
    expect(triggerSets[0]).toMatchObject({
      userId: 'u-ok',
      channels: ['sms', 'email'],
    });
  });

  it('processor reads 24h history from bogle_users/{userId}/outreach_history and honors proactiveFrequency', async () => {
    const historyPaths: string[] = [];
    const transport: ChannelTransport = { send: vi.fn() };
    const { db } = makeMockDb({
      userData: {
        outreachPreferences: {
          enabled: true,
          proactiveFrequency: 'gentle',
          timezone: 'UTC',
          quietHours: { enabled: false },
        },
      },
      triggerData: {
        userId: 'user-42',
        status: 'pending',
        createdAt: new Date(),
        trigger: { type: 'gentle_nudge', priority: 'high', reason: 'hi' },
      },
      recentHistoryCount: 1, // gentle cap is 1/day
      onHistoryPath: (p) => historyPaths.push(p),
    });

    const result = await processTrigger(
      { db: db as never, projectId: 'test', dryRun: false, transport },
      'trig-freq'
    );

    expect(historyPaths).toEqual(['bogle_users/user-42/outreach_history']);
    expect(result.decision?.shouldDeliver).toBe(false);
    expect(result.decision?.reason).toContain('daily outreach cap (1)');
    expect(transport.send).not.toHaveBeenCalled();
  });

  it('allows proactiveFrequency=high to reach daily cap 3 (recentOutreachCount=2 still delivers)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T18:00:00Z'));

    const transport: ChannelTransport = {
      send: vi.fn(async () => ({ status: 'delivered' as const, messageId: 'm-3', reason: 'ok' })),
    };
    const { db } = makeMockDb({
      userData: {
        email: 'hi@example.com',
        outreachPreferences: {
          enabled: true,
          proactiveFrequency: 'high',
          channels: ['email'],
          timezone: 'UTC',
          quietHours: { enabled: false },
        },
      },
      triggerData: {
        userId: 'user-high',
        status: 'pending',
        createdAt: new Date(),
        trigger: { type: 'gentle_nudge', priority: 'high', reason: 'third checkin' },
      },
      recentHistoryCount: 2,
    });

    const result = await processTrigger(
      { db: db as never, projectId: 'test', dryRun: false, transport },
      'trig-high-3'
    );

    expect(result.decision?.shouldDeliver).toBe(true);
    expect(result.decision?.channel).toBe('email');
    expect(transport.send).toHaveBeenCalledOnce();
  });

  it('uses exact custom quietHours remaining delay instead of legacy 540m UTC fallback', async () => {
    // 2026-06-15T01:00:00Z is 01:00 UTC (inside legacy 22-8 UTC window -> 540m)
    // and 21:00 EDT in America/New_York (30m before custom quietHours end 21:30).
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-15T01:00:00Z'));

    const transport: ChannelTransport = { send: vi.fn() };
    const { db } = makeMockDb({
      userData: {
        outreachPreferences: {
          enabled: true,
          timezone: 'America/New_York',
          quietHours: { enabled: true, start: '20:30', end: '21:30' },
        },
      },
      triggerData: {
        userId: 'user-quiet-custom',
        status: 'pending',
        createdAt: new Date(),
        trigger: { type: 'gentle_nudge', priority: 'high', reason: 'hi' },
      },
      recentHistoryCount: 0,
    });

    const result = await processTrigger(
      { db: db as never, projectId: 'test', dryRun: false, transport },
      'trig-quiet-custom'
    );

    expect(result.decision?.shouldDeliver).toBe(true);
    expect(result.decision?.delayMinutes).toBe(30);
    expect(transport.send).not.toHaveBeenCalled();
  });

  it('daily-outreach endpoint queries subscription.tier in [free, friend, partner]', async () => {
    const whereCalls: Array<[string, string, unknown]> = [];
    const mockDb = {
      collection: () => ({
        where: (field: string, op: string, value: unknown) => {
          whereCalls.push([field, op, value]);
          return {
            limit: () => ({
              get: async () => ({ docs: [] }),
            }),
          };
        },
      }),
    };

    const app = createApp({
      env: {
        NODE_ENV: 'production',
        GCP_PROJECT_ID: 'johnb-2025',
        ASYNC_WORKER_ORIGINS: 'https://ferni-async-bmopaivmsq-uc.a.run.app',
      },
      verify: async (_t, aud) => ({
        email: 'scheduler-invoker@johnb-2025.iam.gserviceaccount.com',
        email_verified: true,
        aud: aud[0],
      }),
      config: { db: mockDb as never, projectId: 'johnb-2025', dryRun: true } as WorkerConfig,
    });

    const server: Server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    try {
      const { port } = server.address() as AddressInfo;
      const res = await fetch(`http://127.0.0.1:${port}/jobs/daily-outreach`, {
        method: 'POST',
        headers: { Authorization: 'Bearer ok' },
      });
      expect(res.status).toBe(200);
      expect(whereCalls).toContainEqual(['subscription.tier', 'in', ['free', 'friend', 'partner']]);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
