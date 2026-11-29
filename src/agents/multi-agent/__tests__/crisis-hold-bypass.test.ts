/**
 * The barge-in pause hold is skipped on a call with crisis risk on record, and on a call the
 * check can't name (crisis-hold-bypass.ts). The resume buffer's own rows inject the probe; these
 * rows hold the production probe to the risk the safety module keeps.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { noteCrisisRisk } from '../../../services/safety/index.js';
import { resetCrisisCallRisk } from '../../../services/safety/crisis-call-risk.js';
import { holdBypassedFor } from '../crisis-hold-bypass.js';

afterEach(() => resetCrisisCallRisk());

describe('holdBypassedFor: when the barge-in pause hold is skipped', () => {
  it('a call with risk on record skips the hold, and a clean call keeps it', () => {
    const risky = 'call-with-risk';
    const clean = 'call-without-risk';
    expect(holdBypassedFor(risky)()).toBe(false);
    noteCrisisRisk(risky);
    expect(holdBypassedFor(risky)()).toBe(true);
    expect(holdBypassedFor(clean)()).toBe(false); // risk is per call
  });

  it('a call the probe cannot name skips the hold: no id means no way to rule risk out', () => {
    expect(holdBypassedFor(undefined)()).toBe(true);
  });

  it('asks again each time: risk noted after the probe was built is seen', () => {
    const probe = holdBypassedFor('call-risk-later');
    expect(probe()).toBe(false);
    noteCrisisRisk('call-risk-later');
    expect(probe()).toBe(true);
  });
});
