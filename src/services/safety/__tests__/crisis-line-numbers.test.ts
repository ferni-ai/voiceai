/**
 * The NAMI HelpLine's number as production's crisis resources give it (#4883). crisis-lines.test.ts
 * pins 988, the Crisis Text Line and the 24/7 hotlines; this pins NAMI's phone on every
 * CRISIS_RESOURCES entry, so a one-digit change to it goes red.
 */
import { describe, expect, it } from 'vitest';

import { MENTAL_HEALTH_HELPLINE } from '../crisis-lines.js';
import { CRISIS_RESOURCES } from '../crisis-response.js';

describe('crisis line numbers', () => {
  it("gives the NAMI HelpLine's phone as 1-800-950-6264 on every entry", () => {
    const nami = Object.values(CRISIS_RESOURCES)
      .flat()
      .filter((r) => r.name === 'NAMI Helpline');
    expect(nami.length).toBeGreaterThan(0);
    for (const r of nami) expect(r.phone).toBe('1-800-950-6264');
    expect(MENTAL_HEALTH_HELPLINE.phone).toBe('1-800-950-6264');
  });
});
