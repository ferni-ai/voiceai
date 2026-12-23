/**
 * Crisis resource urgency (crisis-tool-args.ts normalizeCrisisUrgency, via
 * normalizeCrisisResourceArgs): words outside immediate | soon | ongoing never lower it. "high"
 * and "critical" read as immediate, "moderate" as soon, and anything that is not a string as
 * immediate.
 */
import { describe, expect, it } from 'vitest';

import { normalizeCrisisResourceArgs } from '../crisis-tool-args.js';

const urgencyOf = (urgency: unknown): unknown =>
  normalizeCrisisResourceArgs({ crisisType: 'general-distress', urgency }).urgency;

describe('crisis resource urgency outside the three canonical values', () => {
  it('"high" reads as immediate', () => {
    expect(urgencyOf('high')).toBe('immediate');
  });

  it('"critical" reads as immediate', () => {
    expect(urgencyOf('critical')).toBe('immediate');
  });

  it('"moderate" reads as soon', () => {
    expect(urgencyOf('moderate')).toBe('soon');
  });

  it('an urgency that is not a string (a number, null or absent) reads as immediate', () => {
    expect(urgencyOf(3)).toBe('immediate');
    expect(urgencyOf(null)).toBe('immediate');
    expect(normalizeCrisisResourceArgs({ crisisType: 'general-distress' }).urgency).toBe(
      'immediate'
    );
  });
});
