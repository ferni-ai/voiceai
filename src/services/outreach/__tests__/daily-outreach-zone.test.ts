/**
 * The daily outreach job files a re-engagement in the person's zone (#4716): the production
 * caller of recordOutreachEvent brings the saved timezone with OUTREACH_ANALYTICS_PERSON_ZONE on,
 * and reads nothing with it off. Every other outreach path of the job is stubbed to do nothing;
 * outreach-analytics is the real module. Fictional user ids.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

const contact = vi.hoisted(() => ({ getUserContactInfo: vi.fn() }));
vi.mock('../user-contact.js', () => contact);
vi.mock('../reengagement-arc.js', () => ({
  updateReengagementState: vi.fn(() => ({ stage: 'gentle_nudge', daysSinceLastConversation: 10 })),
  getPendingReengagements: vi.fn(async () => [
    {
      id: 're-1',
      type: 'gentle_checkin',
      priority: 'medium',
      persona: 'ferni',
      reason: 'quiet',
      message: 'Hi',
    },
  ]),
  recordReengagementSent: vi.fn(),
  getReengagementSummary: vi.fn(() => ({})),
}));
vi.mock('../decision-engine.js', () => ({
  getOutreachDecisionEngine: () => ({ addTrigger: vi.fn() }),
}));
vi.mock('../outreach-orchestrator.js', () => ({
  getOutreachOrchestrator: () => ({
    evaluateThinkingOfYou: vi.fn(async () => null),
    triggerGrowthReflection: vi.fn(async () => null),
  }),
}));
vi.mock('../life-rhythm-outreach.js', () => ({
  evaluateLifeRhythmOutreach: vi.fn(() => ({ triggered: false })),
  triggerLifeRhythmOutreach: vi.fn(),
}));
vi.mock('../maya-habit-outreach.js', () => ({
  checkStreaksAtRisk: vi.fn(async () => ({ atRisk: false, habits: [] })),
  checkMilestonesToCelebrate: vi.fn(async () => []),
  checkSetbackRecoveryNeeded: vi.fn(async () => []),
  publishStreakProtectionAlert: vi.fn(),
  publishMilestoneCelebration: vi.fn(),
  publishSetbackRecoveryTrigger: vi.fn(),
}));
vi.mock('../onboarding-checkin-arc.js', () => ({
  getPendingCheckIns: vi.fn(async () => []),
  recordCheckInSent: vi.fn(),
  getOnboardingProgress: vi.fn(() => null),
}));
vi.mock('../prediction-driven-outreach.js', () => ({
  evaluatePredictionDrivenOutreach: vi.fn(async () => ({ shouldReach: false })),
}));

import { runDailyOutreachJob } from '../daily-outreach-job.js';
import { getOutreachMetrics } from '../outreach-analytics.js';
import type { UserProfile } from '../../../types/user-profile.js';

const LA = 'America/Los_Angeles';

/** Runs the job once at 05:00 UTC Tuesday 21 Jan 2025 (21:00 Monday in LA) for one user. */
async function runAt(userId: string): Promise<{ sent: number; day: string; slot: string }> {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2025-01-21T05:00:00Z'));
  const profile = {
    id: userId,
    name: 'Riley Test',
    customData: { lastConversationDate: '2025-01-11T00:00:00Z' },
  } as unknown as UserProfile;
  const result = await runDailyOutreachJob({ getUserProfiles: async () => [profile] });
  const m = getOutreachMetrics('day', userId);
  return {
    sent: result.outreachSent,
    day: m.bestDays[0]?.day ?? '',
    slot: m.bestTimeSlots[0]?.slot ?? '',
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  contact.getUserContactInfo.mockReset();
});

describe('daily outreach job: re-engagement analytics by the person zone', () => {
  it('flag on: a Los Angeles user is filed as Monday night, on a UTC or Auckland host', async () => {
    for (const host of ['UTC', 'Pacific/Auckland']) {
      vi.stubEnv('TZ', host);
      vi.stubEnv('OUTREACH_ANALYTICS_PERSON_ZONE', 'on');
      contact.getUserContactInfo.mockResolvedValue({ timezone: LA });
      const userId = `u-riley-test-on-${host}`;
      expect(await runAt(userId), host).toEqual({ sent: 1, day: 'Monday', slot: 'night' });
      expect(contact.getUserContactInfo).toHaveBeenCalledWith(userId);
    }
  });

  it('flag off: the same send is Tuesday on the server clock, and no zone is read', async () => {
    for (const [host, slot] of [
      ['UTC', 'early_morning'],
      ['Pacific/Auckland', 'evening'],
    ]) {
      vi.stubEnv('TZ', host);
      vi.stubEnv('OUTREACH_ANALYTICS_PERSON_ZONE', 'off');
      contact.getUserContactInfo.mockResolvedValue({ timezone: LA });
      expect(await runAt(`u-riley-test-off-${host}`), host).toEqual({
        sent: 1,
        day: 'Tuesday',
        slot,
      });
      expect(contact.getUserContactInfo).not.toHaveBeenCalled();
    }
  });
});
