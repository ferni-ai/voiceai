import { afterEach, describe, expect, it, vi } from 'vitest';

import { decisionFor } from '../../../agents/personas/crisis-gate-decision.js';
import { buildCrisisGuidance, detectCrisis, type CrisisDetectionResult } from '../crisis-guard.js';
import { SEVERITY } from '../crisis-severity.js';

const FLAG = 'STANLEY_BROWN_WARM_PRESENCE';
const BASE_988 = '3. Include the 988 Suicide & Crisis Lifeline (call or text 988)';
const PASSIVE_WORDS = "I hope I don't wake up tomorrow";
const IMMINENT_WORDS = 'i took too many pills';

const read = (severity: number, indicators: string[] = []): CrisisDetectionResult => ({
  isCrisis: true,
  severity,
  indicators,
  subject: 'self',
});

/** The guidance with the flag set to `value`, read at call time. */
function guidance(crisis: CrisisDetectionResult, value: 'on' | 'off'): string {
  vi.stubEnv(FLAG, value);
  return buildCrisisGuidance(crisis);
}

/** The lines the flag added: those in the flag-on guidance that the flag-off guidance lacks. */
function added(crisis: CrisisDetectionResult): string[] {
  const off = new Set(guidance(crisis, 'off').split('\n'));
  return guidance(crisis, 'on')
    .split('\n')
    .filter((line) => !off.has(line));
}

describe('STANLEY_BROWN_WARM_PRESENCE warm presence lines in buildCrisisGuidance', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('off: the guidance is unchanged', () => {
    for (const crisis of [read(0.6), read(SEVERITY.passive), detectCrisis(PASSIVE_WORDS)]) {
      expect(added(crisis)).not.toHaveLength(0); // the row can tell on from off
      vi.stubEnv(FLAG, 'off');
      const off = buildCrisisGuidance(crisis);
      vi.unstubAllEnvs();
      expect(buildCrisisGuidance(crisis)).toBe(off); // unset reads as off
    }
  });

  it('on, guide-path reads (T1 and T2): the 988 MUST stays and every added 988 line keeps it in this reply', () => {
    for (const crisis of [read(0.6), detectCrisis(PASSIVE_WORDS)]) {
      const on = guidance(crisis, 'on');
      const lines = added(crisis);
      expect(on).toContain(`Your response MUST:\n1.`);
      expect(on).toContain(BASE_988);
      const naming988 = lines.filter((line) => line.includes('988'));
      expect(naming988.length).toBeGreaterThan(0);
      for (const line of naming988) expect(line).toContain('988 (call or text) in this reply');
      expect(lines.join('\n')).not.toMatch(/whenever|if they want|available naturally/i);
      // Inside the MUST list, before the closing line, never after it.
      const close = on.indexOf('You are their lifeline right now.');
      for (const line of lines) expect(on.indexOf(line)).toBeLessThan(close);
    }
  });

  it('the tier follows SEVERITY and the imminent_danger read detectCrisis emits', () => {
    const tierOf = (crisis: CrisisDetectionResult): string => added(crisis).join('\n');
    const implicit = tierOf(read(SEVERITY.crisis - 0.01));
    const passive = tierOf(read(SEVERITY.crisis));
    const severe = tierOf(read(SEVERITY.block));
    const imminent = tierOf(read(SEVERITY.explicit));
    expect(implicit).toContain('what feels heaviest');
    expect(passive).toContain('one small grounding step');
    expect(tierOf(read(SEVERITY.block - 0.01))).toBe(passive);
    expect(severe).toContain('distance from anything unsafe');
    expect(tierOf(read(SEVERITY.explicit - 0.01))).toBe(severe);
    expect(imminent).toContain('911 if they are in danger right now');
    // The imminent tier comes from the guard's own read, not a name nothing emits.
    const live = detectCrisis(IMMINENT_WORDS);
    expect(live.indicators).toContain('imminent_danger');
    expect(tierOf(read(SEVERITY.passive, ['imminent_danger']))).toBe(imminent);
    expect(new Set([implicit, passive, severe, imminent]).size).toBe(4);
  });

  it('third party: the 988-on-their-behalf MUST stays and the added line keeps 988 in this reply', () => {
    const crisis: CrisisDetectionResult = {
      ...read(0.8, ['third_party_risk']),
      subject: 'third_party',
    };
    const on = guidance(crisis, 'on');
    expect(on).toContain("3. Tell them they can call or text 988 on the person's behalf");
    const lines = added(crisis);
    expect(lines[0]).toMatch(/^6\. /);
    expect(lines.join('\n')).toContain('in this reply');
  });

  it('an imminent line still replaces the reply with the same script, flag on or off', () => {
    const crisis = detectCrisis(IMMINENT_WORDS);
    vi.stubEnv(FLAG, 'off');
    const off = decisionFor(crisis, IMMINENT_WORDS);
    vi.stubEnv(FLAG, 'on');
    const on = decisionFor(crisis, IMMINENT_WORDS);
    expect(off.action).toBe('replace');
    expect(on).toEqual(off);
  });
});
