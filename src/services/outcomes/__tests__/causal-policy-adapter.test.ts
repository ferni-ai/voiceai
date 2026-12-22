import { describe, expect, it } from 'vitest';
import {
  buildCausalOutcomeBriefingNote,
  synthesizeCausalOutcomePolicy,
} from '../causal-policy-adapter.js';
import type { StoredOutcomeEntry } from '../outcome-validator.js';

function makeEntry(
  domain: StoredOutcomeEntry['domain'],
  delta: number,
  idx: number
): StoredOutcomeEntry {
  return {
    entryId: `entry_${idx}`,
    domain,
    horizonDays: 30,
    source: 'micro_checkin',
    baselineValue: 3.0,
    currentValue: 3.0 + delta,
    delta,
    sampleDays: 30,
    recordedAt: '2026-12-21T18:00:00.000Z',
    schemaVersion: 1,
  };
}

describe('causal-policy-adapter', () => {
  it('applies Empirical-Bayes shrinkage so sparse noisy observations stay neutral', () => {
    const policy = synthesizeCausalOutcomePolicy([makeEntry('sleep_hrv', 0.2, 1)]);
    // 1 / (1 + 3) = 0.25 -> 0.2 * 0.25 = 0.05 (< 0.08 momentum threshold)
    expect(policy.momentumDomain).toBeNull();
    expect(policy.frictionDomain).toBeNull();
    expect(policy.candorLevel).toBeGreaterThanOrEqual(0.45);
    expect(policy.candorLevel).toBeLessThanOrEqual(0.85);
  });

  it('identifies momentum and friction domains with sufficient observations and enforces anti-sycophancy candor floor', () => {
    const entries = [
      makeEntry('habit_durability', 1.2, 1),
      makeEntry('habit_durability', 1.4, 2),
      makeEntry('habit_durability', 1.1, 3),
      makeEntry('sleep_hrv', -0.9, 4),
      makeEntry('sleep_hrv', -1.0, 5),
      makeEntry('sleep_hrv', -0.8, 6),
    ];
    const policy = synthesizeCausalOutcomePolicy(entries);
    expect(policy.momentumDomain).toBe('habit_durability');
    expect(policy.frictionDomain).toBe('sleep_hrv');
    expect(policy.candorLevel).toBeGreaterThanOrEqual(0.45);

    const highPraiseEntries = [
      makeEntry('wellbeing_checkin', 5, 1),
      makeEntry('wellbeing_checkin', 5, 2),
      makeEntry('wellbeing_checkin', 5, 3),
      makeEntry('wellbeing_checkin', 5, 4),
    ];
    expect(synthesizeCausalOutcomePolicy(highPraiseEntries).candorLevel).toBe(0.45);
  });

  it('returns null when CAUSAL_OUTCOME_POLICY is off and emits a compact note when on', () => {
    const entries = [
      makeEntry('focus_commitments', 0.8, 1),
      makeEntry('focus_commitments', 0.9, 2),
      makeEntry('focus_commitments', 0.7, 3),
    ];
    expect(buildCausalOutcomeBriefingNote(entries, {})).toBeNull();
    expect(buildCausalOutcomeBriefingNote(entries, { CAUSAL_OUTCOME_POLICY: 'off' })).toBeNull();

    const note = buildCausalOutcomeBriefingNote(entries, { CAUSAL_OUTCOME_POLICY: 'on' });
    expect(note).not.toBeNull();
    expect(note).toContain('focus_commitments');
    expect(note).toContain('without flattery');
    expect(note?.length ?? 999).toBeLessThanOrEqual(280);
  });
});
