import { describe, expect, it } from 'vitest';
import { cadenceHold, engagementLevel } from '../outreach-cadence.js';

describe('Wire 2 — Causal Outreach Restraint', () => {
  it('keeps cadenceHold byte-identical when FRONTIER_LIVE_MEMORY_OUTREACH is off', () => {
    const now = Date.now();
    // Exact bogle_users doc shape passed by automated-scheduler.ts
    const fatiguedDoc = {
      lastContact: new Date(now - 12 * 86_400_000).toISOString(),
      lastOutreachDate: new Date(now - 5 * 86_400_000).toISOString(),
      outreachUnanswered: 2,
      totalConversations: 4,
    };
    const level = engagementLevel(fatiguedDoc, now);
    expect(level).toBe('low');
    expect(cadenceHold(fatiguedDoc, level, now, {})).toBeNull();
  });

  it('holds back proactive outreach on real bogle_users fatigue signals while allowing active engaged users', () => {
    const env = { FRONTIER_LIVE_MEMORY_OUTREACH: 'on' };
    const now = Date.now();
    // Exact production bogle_users document shapes (no synthetic stress/energy fields)
    const fatiguedDoc = {
      lastContact: new Date(now - 12 * 86_400_000).toISOString(),
      lastOutreachDate: new Date(now - 5 * 86_400_000).toISOString(),
      outreachUnanswered: 2,
      totalConversations: 4,
    };
    const engagedDoc = {
      lastContact: new Date(now - 1 * 86_400_000).toISOString(),
      lastOutreachDate: new Date(now - 3 * 86_400_000).toISOString(),
      outreachUnanswered: 0,
      totalConversations: 18,
    };

    expect(cadenceHold(fatiguedDoc, engagementLevel(fatiguedDoc, now), now, env)).toBe(
      'Causal restraint hold (unanswered/disengagement fatigue)'
    );
    expect(cadenceHold(engagedDoc, engagementLevel(engagedDoc, now), now, env)).toBeNull();
  });
});
