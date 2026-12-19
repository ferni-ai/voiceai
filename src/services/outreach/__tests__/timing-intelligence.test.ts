import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../firestore-persistence.js', () => ({
  loadOutreachProfile: vi.fn().mockResolvedValue(null),
  saveOutreachProfile: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../../memory/profile-store.js', () => ({
  getProfileStore: vi.fn().mockResolvedValue({
    getProfile: vi.fn().mockResolvedValue(null),
  }),
}));

import {
  addNeverDuringRule,
  calculateOptimalTime,
  clearUserTimingData,
  getTimingProfile,
  isGoodTimeForOutreach,
  recordInteraction,
  updateTimingPreferences,
} from '../timing-intelligence.js';

describe('timing-intelligence', () => {
  const userId = 'timing-test-user';

  afterEach(() => {
    clearUserTimingData(userId);
  });

  it('initializes default profile and updates preferences', () => {
    const profile = getTimingProfile(userId);
    expect(profile.preferences.timezone).toBe('America/New_York');
    updateTimingPreferences(userId, { quietHoursStart: '21:00', quietHoursEnd: '08:00' });
    expect(getTimingProfile(userId).preferences.quietHoursStart).toBe('21:00');
  });

  it('blocks outreach during quiet hours and never-during rules', () => {
    addNeverDuringRule(userId, {
      description: 'morning meditation',
      startTime: '09:00',
      endTime: '10:00',
      isRecurring: true,
    });
    const blocked = new Date(2026, 5, 10, 9, 30, 0);
    const quiet = new Date(2026, 5, 10, 23, 0, 0);
    const ctx = {
      trigger: { type: 'checkin', priority: 'medium' as const },
      channel: 'sms' as const,
    };
    expect(isGoodTimeForOutreach(userId, blocked, ctx).isGood).toBe(false);
    expect(isGoodTimeForOutreach(userId, quiet, ctx).isGood).toBe(false);
  });

  it('learns preferred response hours from recorded interactions', () => {
    const t = new Date(2026, 5, 10, 15, 0, 0);
    recordInteraction(userId, {
      channel: 'sms',
      wasOutreach: true,
      gotResponse: true,
      responseTimeMs: 120_000,
      timestamp: t,
    });
    const profile = getTimingProfile(userId);
    expect(profile.engagementPatterns.totalInteractions).toBe(1);
    expect(profile.engagementPatterns.totalResponses).toBe(1);
    expect(profile.engagementPatterns.responseRateByHour.get(15)).toBeGreaterThan(0.5);
  });

  it('calculates an optimal outreach time decision with valid confidence', () => {
    const decision = calculateOptimalTime(userId, {
      trigger: { type: 'checkin', priority: 'high' },
      channel: 'sms',
    });
    expect(decision.optimalTime).toBeInstanceOf(Date);
    expect(decision.confidence).toBeGreaterThan(0);
    expect(decision.reasoning.length).toBeGreaterThan(0);
  });
});
