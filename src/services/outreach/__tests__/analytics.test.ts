/**
 * The outreach engine's in-memory analytics: what #4839 keeps after deleting the unread
 * per-user and global stats. Recording, period rates, pruning and the per-user clear.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  calculatePeriodAnalytics,
  clearUserAnalyticsData,
  pruneOldAnalyticsData,
  recordOutreachEvent,
  recordResponseEvent,
} from '../analytics.js';
import type { OutreachDecision } from '../decision-engine.js';

const { trackOutreachResponse } = vi.hoisted(() => ({ trackOutreachResponse: vi.fn() }));
vi.mock('../../analytics/better-than-human-telemetry.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../analytics/better-than-human-telemetry.js')>()),
  getBetterThanHumanTelemetry: () => ({ trackOutreachResponse }),
}));

const DAY = 24 * 60 * 60 * 1000;
const users = new Set<string>();

function decide(
  userId: string,
  id: string,
  over: Partial<OutreachDecision> & { type?: OutreachDecision['trigger']['type'] } = {}
): OutreachDecision {
  users.add(userId);
  const { type = 'follow_up', ...rest } = over;
  return {
    trigger: { id, userId, type, priority: 'medium', reason: 'test', createdAt: new Date() },
    decision: 'send',
    decidedAt: new Date(),
    ...rest,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
  trackOutreachResponse.mockClear();
});

afterEach(() => {
  for (const u of users) clearUserAnalyticsData(u);
  users.clear();
  vi.useRealTimers();
});

describe('outreach analytics (kept by #4839)', () => {
  it('a decision recorded twice is one event with the later channel and persona', () => {
    recordOutreachEvent(decide('uid-a', 't1', { persona: 'maya' }), 'sms');
    const id = recordOutreachEvent(decide('uid-a', 't1', { persona: 'peter' }), 'email');
    expect(id).toBe('t1');
    const stats = calculatePeriodAnalytics(7);
    expect(stats.totalOutreach).toBe(1);
    expect(stats.byChannel).toEqual({ email: { sent: 1, responded: 0, rate: 0 } });
    expect(Object.keys(stats.byPersona)).toEqual(['peter']);
  });

  it('only sends count, and a no_response is not a response', () => {
    recordOutreachEvent(decide('uid-a', 's1'), 'sms');
    recordOutreachEvent(decide('uid-a', 's2'), 'sms');
    recordOutreachEvent(decide('uid-a', 'k1', { decision: 'skip', skipReason: 'quiet' }), 'sms');
    recordOutreachEvent(decide('uid-a', 'd1', { decision: 'defer' }), 'sms');
    recordResponseEvent({ outreachId: 's1', userId: 'uid-a', responseType: 'reply' });
    recordResponseEvent({ outreachId: 's2', userId: 'uid-a', responseType: 'no_response' });
    const stats = calculatePeriodAnalytics(7);
    expect(stats.totalOutreach).toBe(2);
    expect(stats.responseRate).toBe(0.5);
  });

  it('rates are kept per channel, trigger and persona', () => {
    recordOutreachEvent(decide('uid-a', 'a1', { type: 'celebration', persona: 'maya' }), 'sms');
    recordOutreachEvent(decide('uid-a', 'a2', { type: 'celebration', persona: 'maya' }), 'call');
    recordOutreachEvent(decide('uid-b', 'b1', { type: 'reengagement' }), 'call');
    recordResponseEvent({ outreachId: 'a1', userId: 'uid-a', responseType: 'reply' });
    recordResponseEvent({ outreachId: 'b1', userId: 'uid-b', responseType: 'call_answered' });
    const stats = calculatePeriodAnalytics(7);
    expect(stats.byChannel).toEqual({
      sms: { sent: 1, responded: 1, rate: 1 },
      call: { sent: 2, responded: 1, rate: 0.5 },
    });
    expect(stats.byTrigger).toEqual({
      celebration: { sent: 2, responded: 1, rate: 0.5 },
      reengagement: { sent: 1, responded: 1, rate: 1 },
    });
    expect(stats.byPersona).toEqual({
      maya: { sent: 2, responded: 1, rate: 0.5 },
      ferni: { sent: 1, responded: 1, rate: 1 },
    });
  });

  it('the period leaves out sends older than its days', () => {
    recordOutreachEvent(decide('uid-a', 'old'), 'sms');
    recordResponseEvent({ outreachId: 'old', userId: 'uid-a', responseType: 'reply' });
    vi.setSystemTime(Date.now() + 8 * DAY);
    recordOutreachEvent(decide('uid-a', 'new'), 'sms');
    expect(calculatePeriodAnalytics(7)).toMatchObject({ totalOutreach: 1, responseRate: 0 });
    expect(calculatePeriodAnalytics(30)).toMatchObject({ totalOutreach: 2, responseRate: 0.5 });
  });

  it('the period leaves out a reply older than its days, even to a send inside them', () => {
    recordOutreachEvent(decide('uid-a', 's1'), 'sms');
    recordResponseEvent({ outreachId: 's1', userId: 'uid-a', responseType: 'reply' });
    vi.setSystemTime(Date.now() + 8 * DAY);
    // Recording the same decision again moves the send to now, so only the reply is outside 7 days.
    recordOutreachEvent(decide('uid-a', 's1'), 'sms');
    expect(calculatePeriodAnalytics(7)).toMatchObject({ totalOutreach: 1, responseRate: 0 });
    // The reply does belong to this send: a period long enough to hold it counts it.
    expect(calculatePeriodAnalytics(30)).toMatchObject({ totalOutreach: 1, responseRate: 1 });
  });

  it('prune drops sends and responses older than the cutoff and counts both', () => {
    recordOutreachEvent(decide('uid-a', 'old'), 'sms');
    recordResponseEvent({ outreachId: 'old', userId: 'uid-a', responseType: 'reply' });
    vi.setSystemTime(Date.now() + 91 * DAY);
    recordOutreachEvent(decide('uid-a', 'new'), 'sms');
    expect(pruneOldAnalyticsData(90)).toBe(2);
    expect(calculatePeriodAnalytics(365).totalOutreach).toBe(1);
    expect(pruneOldAnalyticsData(90)).toBe(0);
  });

  it("clearing a user removes all of that user's events and keeps everyone else's", () => {
    recordOutreachEvent(decide('uid-a', 'a1', { persona: 'maya' }), 'sms');
    recordOutreachEvent(decide('uid-b', 'b1', { persona: 'peter' }), 'call');
    recordResponseEvent({ outreachId: 'a1', userId: 'uid-a', responseType: 'reply' });
    recordResponseEvent({ outreachId: 'b1', userId: 'uid-b', responseType: 'reply' });
    clearUserAnalyticsData('uid-a');
    // Only uid-b's send and its reply are left.
    expect(calculatePeriodAnalytics(7)).toEqual({
      periodDays: 7,
      totalOutreach: 1,
      responseRate: 1,
      byChannel: { call: { sent: 1, responded: 1, rate: 1 } },
      byTrigger: { follow_up: { sent: 1, responded: 1, rate: 1 } },
      byPersona: { peter: { sent: 1, responded: 1, rate: 1 } },
    });
    // uid-a's reply is gone too: the same send recorded again has nothing answering it.
    recordOutreachEvent(decide('uid-a', 'a1', { persona: 'maya' }), 'sms');
    expect(calculatePeriodAnalytics(7).byPersona.maya).toEqual({ sent: 1, responded: 0, rate: 0 });
  });

  it('telemetry hears a member response only, never a no_response or a non-member', () => {
    recordResponseEvent({ outreachId: 'x', userId: 'uid-a', responseType: 'reply' });
    recordResponseEvent({ outreachId: 'y', userId: 'uid-a', responseType: 'no_response' });
    recordResponseEvent({ outreachId: 'z', userId: 'anon:caller', responseType: 'reply' });
    users.add('uid-a').add('anon:caller');
    expect(trackOutreachResponse).toHaveBeenCalledTimes(1);
    expect(trackOutreachResponse).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'uid-a', outreachId: 'x', responseType: 'reply' })
    );
  });
});
