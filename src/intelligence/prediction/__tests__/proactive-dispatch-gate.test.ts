/**
 * Unit + integration tests for the unified fail-closed `ProactiveDispatchGate`,
 * R2 cue waker, and flag-off byte-identical wiring across all 4 proactive channels
 * (`pondering`, `commitment-push`, `outreach-jobs`, `cue-waker`).
 *
 * Fictional fixtures only (Sam Rivera, Mia, Biscuit, 555-0142, sam@example.com).
 */

import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_BASE_COOLDOWN_MS,
  DEFAULT_DAILY_CAP,
  DEFAULT_MAX_COOLDOWN_MS,
  DEFAULT_WEEKLY_CAP,
  computeExponentialBackoffMs,
  evaluateDueCueTriggers,
  evaluateProactiveDispatchGate,
  evaluateProactiveDispatchIfEnabled,
  type ProactiveChannel,
} from '../index.js';
import { buildPonderingDispatchGate } from '../../../api/scheduled-jobs/intelligence-jobs.js';
import { sendCommitmentPushes } from '../../../api/scheduled-jobs/commitment-push.js';
import {
  filterProfilesWithDispatchGate,
  gateOutreachProfile,
} from '../../../api/scheduled-jobs/outreach-jobs.js';
import { runCueWakerSweepIfEnabled } from '../../../api/scheduled-jobs/reminder-jobs.js';
import { makeCueHyperedge } from './fixtures.js';

vi.mock('../../../services/outreach/proactive-channels/proactive-tick.js', () => ({
  proactiveUserIds: vi.fn(async () => []),
}));

const DAYTIME_NY = '2026-12-09T19:00:00.000Z'; // 14:00 EST (inside 08:00..21:00)
const QUIET_NY = '2026-12-10T04:30:00.000Z'; // 23:30 EST (quiet hours)
const NEXT_OPEN_NY = '2026-12-10T13:00:00.000Z'; // 08:00 EST next morning

const CHANNELS: readonly ProactiveChannel[] = [
  'pondering',
  'commitment-push',
  'outreach-jobs',
  'cue-waker',
];

describe('evaluateProactiveDispatchGate', () => {
  it.each([
    ['crisisActive', { crisisActive: true }, 'crisis_active'],
    ['sensitivity=crisis_locked', { sensitivity: 'crisis_locked' as const }, 'crisis_active'],
    ['minorHold', { minorHold: true }, 'minor_care_hold'],
    ['sensitivity=minor_held', { sensitivity: 'minor_held' as const }, 'minor_care_hold'],
    ['letThemLead', { letThemLead: true }, 'let_them_lead'],
    ['sensitivity=let_them_lead', { sensitivity: 'let_them_lead' as const }, 'let_them_lead'],
    ['userOptedOut', { userOptedOut: true }, 'user_opted_out'],
    ['hasForgottenSource', { hasForgottenSource: true }, 'forgotten_source'],
    ['focusHold', { focusHold: true }, 'focus_hold'],
  ])('suppresses fail-closed on %s across all 4 proactive channels', (_, patch, expectedReason) => {
    for (const channel of CHANNELS) {
      const res = evaluateProactiveDispatchGate({
        channel,
        nowIso: DAYTIME_NY,
        timeZone: 'America/New_York',
        ...patch,
      });
      expect(res.decision).toBe('suppress');
      expect(res.reason).toBe(expectedReason);
      expect(res.channel).toBe(channel);
    }
  });

  it('defers quiet-hours circadian outreach to exact next local open window', () => {
    const res = evaluateProactiveDispatchGate({
      channel: 'outreach-jobs',
      nowIso: QUIET_NY,
      timeZone: 'America/New_York',
    });
    expect(res.decision).toBe('defer');
    expect(res.reason).toBe('quiet_hours_circadian');
    expect(res.deferUntil).toBe(NEXT_OPEN_NY);

    const allowed = evaluateProactiveDispatchGate({
      channel: 'outreach-jobs',
      nowIso: DAYTIME_NY,
      timeZone: 'America/New_York',
    });
    expect(allowed.decision).toBe('allow');
    expect(allowed.reason).toBe('allowed');
  });

  it('enforces default 1/day and 3/week caps, 0/non-finite caps fail-closed, and exponential backoff', () => {
    expect(DEFAULT_DAILY_CAP).toBe(1);
    expect(DEFAULT_WEEKLY_CAP).toBe(3);
    expect(computeExponentialBackoffMs(0, 1000, 100_000)).toBe(0);
    expect(computeExponentialBackoffMs(1, 1000, 100_000)).toBe(2000);
    expect(computeExponentialBackoffMs(2, 1000, 100_000)).toBe(4000);
    expect(computeExponentialBackoffMs(3, 1000, 100_000)).toBe(8000);
    expect(computeExponentialBackoffMs(20, DEFAULT_BASE_COOLDOWN_MS, DEFAULT_MAX_COOLDOWN_MS)).toBe(
      DEFAULT_MAX_COOLDOWN_MS
    );

    const evalBudget = (
      budget: Parameters<typeof evaluateProactiveDispatchGate>[0]['budget'],
      channel: ProactiveChannel = 'outreach-jobs'
    ) =>
      evaluateProactiveDispatchGate({
        channel,
        nowIso: DAYTIME_NY,
        timeZone: 'America/New_York',
        budget,
      });

    expect(
      evalBudget({ sentToday: 1, sentThisWeek: 1, consecutiveDismissals: 0 }, 'commitment-push')
    ).toMatchObject({ decision: 'suppress', reason: 'daily_cap_reached' });
    expect(
      evalBudget({ sentToday: 0, sentThisWeek: 3, consecutiveDismissals: 0 }, 'commitment-push')
    ).toMatchObject({ decision: 'suppress', reason: 'weekly_cap_reached' });

    for (const badCap of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(
        evalBudget({ sentToday: 0, sentThisWeek: 0, consecutiveDismissals: 0, dailyCap: badCap })
      ).toMatchObject({ decision: 'suppress', reason: 'daily_cap_reached' });
      expect(
        evalBudget({ sentToday: 0, sentThisWeek: 0, consecutiveDismissals: 0, weeklyCap: badCap })
      ).toMatchObject({ decision: 'suppress', reason: 'weekly_cap_reached' });
    }

    // 2 consecutive dismissals with 6h base -> 24h backoff; last outreach 10h ago -> defer 14h
    const tenHoursAgo = new Date(Date.parse(DAYTIME_NY) - 10 * 3_600_000).toISOString();
    const backedOff = evalBudget({
      sentToday: 0,
      sentThisWeek: 1,
      consecutiveDismissals: 2,
      lastOutreachAt: tenHoursAgo,
    });
    expect(backedOff.decision).toBe('defer');
    expect(backedOff.reason).toBe('backoff_active');
    expect(backedOff.backoffMs).toBe(24 * 3_600_000);
    expect(backedOff.deferUntil).toBe(
      new Date(Date.parse(tenHoursAgo) + 24 * 3_600_000).toISOString()
    );

    // 25h after last outreach -> backoff cleared, allowed
    const twentyFiveHoursAgo = new Date(Date.parse(DAYTIME_NY) - 25 * 3_600_000).toISOString();
    expect(
      evalBudget({
        sentToday: 0,
        sentThisWeek: 1,
        consecutiveDismissals: 2,
        lastOutreachAt: twentyFiveHoursAgo,
      }).decision
    ).toBe('allow');
  });

  it('suppresses predictions whose calibrated confidence falls below floor', () => {
    const res = evaluateProactiveDispatchGate({
      channel: 'cue-waker',
      nowIso: DAYTIME_NY,
      timeZone: 'America/New_York',
      rawConfidence: 0.7,
      platt: { slope: 0.6, intercept: -1.5, fittedSamples: 20, brierBefore: 0.4, brierAfter: 0.15 },
      minCalibratedConfidence: 0.55,
    });
    expect(res.decision).toBe('suppress');
    expect(res.reason).toBe('low_calibrated_confidence');
    expect(res.calibratedConfidence).toBeLessThan(0.55);
  });
});

describe('flag-off byte-identical wiring across all 4 channels', () => {
  it('returns strict no-op when PROACTIVE_DISPATCH_GATE / PREDICTIVE_COMPANION are off', async () => {
    const offEnv = { PROACTIVE_DISPATCH_GATE: 'off', PREDICTIVE_COMPANION: 'off' };

    expect(
      evaluateProactiveDispatchIfEnabled(
        { channel: 'outreach-jobs', nowIso: QUIET_NY, crisisActive: true },
        offEnv
      )
    ).toBeNull();

    // 1. Pondering hook
    expect(buildPonderingDispatchGate(offEnv)).toBeUndefined();
    const onPonderGate = buildPonderingDispatchGate({ PROACTIVE_DISPATCH_GATE: 'on' });
    expect(onPonderGate).toBeDefined();
    expect(
      onPonderGate!({
        uid: 'u_sam',
        now: new Date(DAYTIME_NY),
        timeZone: 'America/New_York',
        crisisActive: true,
      })
    ).toMatchObject({ decision: 'suppress', reason: 'crisis_active' });

    // 2. Commitment push hook: flag-off never calls gateContext and sends identically
    const gateContextSpy = vi.fn(() => ({ crisisActive: true }));
    const sendSpy = vi.fn(async () => true);
    const markSpy = vi.fn(async () => undefined);
    const dueRow = {
      userId: 'u_sam_rivera',
      commitment: {
        id: 'cmt_1',
        statement: 'walk Biscuit at 7am',
        followUpAfter: Date.parse(DAYTIME_NY) - 60_000,
        createdAt: Date.parse(DAYTIME_NY) - 86_400_000,
        followUpCount: 0,
      },
    };
    const sentOff = await sendCommitmentPushes(
      {
        scan: async () => [dueRow],
        send: sendSpy,
        store: { markFollowedUp: markSpy } as never,
        env: offEnv,
        gateContext: gateContextSpy,
      },
      Date.parse(DAYTIME_NY)
    );
    expect(sentOff).toBe(1);
    expect(gateContextSpy).not.toHaveBeenCalled();

    // Flag-on blocks crisis commitment push before send
    sendSpy.mockClear();
    const sentOn = await sendCommitmentPushes(
      {
        scan: async () => [dueRow],
        send: sendSpy,
        store: { markFollowedUp: markSpy } as never,
        env: { PROACTIVE_DISPATCH_GATE: 'on' },
        gateContext: gateContextSpy,
      },
      Date.parse(DAYTIME_NY)
    );
    expect(sentOn).toBe(0);
    expect(gateContextSpy).toHaveBeenCalledTimes(1);
    expect(sendSpy).not.toHaveBeenCalled();

    // 3. Outreach jobs hook (including forwarded budget, letThemLead, and reachWindows)
    const profiles = [
      { id: 'u_sam', preferences: { timezone: 'America/New_York' } },
      { id: 'u_blocked', crisisActive: true, preferences: { timezone: 'America/New_York' } },
      { id: 'u_ltl', preferences: { timezone: 'America/New_York', letThemLead: true } },
      {
        id: 'u_capped',
        preferences: { timezone: 'America/New_York' },
        outreachBudget: { sentToday: 1, sentThisWeek: 1, consecutiveDismissals: 0 },
      },
    ];
    expect(gateOutreachProfile(profiles[1]!, DAYTIME_NY, offEnv)).toBeNull();
    expect(filterProfilesWithDispatchGate(profiles, DAYTIME_NY, offEnv)).toHaveLength(4);
    expect(
      filterProfilesWithDispatchGate(profiles, DAYTIME_NY, { PROACTIVE_DISPATCH_GATE: 'on' }).map(
        (p) => p.id
      )
    ).toEqual(['u_sam']);

    // 4. R2 cue waker hook (stale date_before skipped, domain persona routed, entity sensitivity enforced)
    const staleDateBefore = {
      ...makeCueHyperedge('he_stale_before', 'ordinary'),
      temporal: {
        validFrom: '2026-12-01T12:00:00.000Z',
        validTo: '2026-12-05T12:00:00.000Z',
        invalidatedAt: null,
      },
    };
    const cues = [
      makeCueHyperedge('he_due_ok', 'ordinary'),
      makeCueHyperedge('he_due_let_them_lead', 'let_them_lead'),
      staleDateBefore,
    ];

    expect(
      runCueWakerSweepIfEnabled({ nowIso: DAYTIME_NY, hyperedges: cues, env: offEnv })
    ).toBeNull();
    const woken = evaluateDueCueTriggers({
      nowIso: DAYTIME_NY,
      hyperedges: cues,
      timeZone: 'America/New_York',
      env: { PREDICTIVE_COMPANION: 'on' },
    });
    expect(woken.allowed.map((c) => c.hyperedgeId)).toEqual(['he_due_ok']);
    expect(woken.allowed[0]?.ownerPersonaId).toBe('jordan-taylor');
    expect(woken.skippedInactiveCount).toBe(1);
    expect(woken.gated).toHaveLength(1);
    expect(woken.gated[0]?.decision).toMatchObject({
      decision: 'suppress',
      reason: 'let_them_lead',
    });
  });
});
