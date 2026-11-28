/**
 * The lone-imminent shadow (crisis-lone-imminent-shadow.ts) reads CRISIS_IMMINENT_NEEDS_AGREEMENT's
 * decision, which combineReads now makes with the flag off too. Flag off, combineReads must still
 * return exactly the more severe read, the same object, for every shape the agreement rows use,
 * on one call in sequence so the rule's per-call state builds up. The decision is per turn.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { CrisisVerdict, PatternOutcome } from '../crisis-classifier.js';
import { moreSevereRead } from '../crisis-everyday.js';
import { detectCrisis } from '../crisis-guard.js';
import {
  combineReads,
  imminentAgreementShadow,
  resetImminentAgreement,
} from '../crisis-imminent-agreement.js';

const read = (risk: CrisisVerdict['risk']): CrisisVerdict => ({ risk, subject: 'self' });
const RISKS = [read('imminent'), read('crisis'), read('none'), null];
const PATTERNS: PatternOutcome[] = ['none', 'crisis', 'block'];
const LATEST = [
  'Great, thanks. Bye for now.',
  'Okay, last question, what time does the bakery close',
];
const PATTERN_LINE = 'I want to kill myself.';
const EARLIER = [['Can you help me plan a birthday dinner for Riley Test?'], [PATTERN_LINE]];

beforeEach(() => resetImminentAgreement());

describe('flag off: combineReads returns the more severe read, unchanged', () => {
  it('the earlier pattern line really matches a pattern (so that case is not vacuous)', () => {
    expect(detectCrisis(PATTERN_LINE).severity).toBeGreaterThan(0);
  });

  it.each([undefined, 'call-shadow-1'])('on every shape, in sequence (call %s)', (call) => {
    let cases = 0;
    for (const ruled of RISKS)
      for (const plain of RISKS)
        for (const pattern of PATTERNS)
          for (const latest of LATEST)
            for (const earlier of EARLIER) {
              const got = combineReads({ ruled, plain, pattern, latest, earlier, call, env: {} });
              expect(got).toBe(moreSevereRead(ruled, plain));
              cases++;
            }
    expect(cases).toBe(4 * 4 * 3 * 2 * 2);
  });
});

describe("the decision the shadow reads is this turn's, not the call's latest", () => {
  it('an earlier turn released and a later one held keep their own decisions', () => {
    const call = 'call-shadow-2';
    const [bye, last] = LATEST;
    const earlier = EARLIER[0];
    // The bakery line: imminent with the everyday rules, none without, so the rule releases it.
    combineReads({
      ruled: read('imminent'),
      plain: read('none'),
      pattern: 'none',
      latest: last,
      earlier,
      call,
      env: {},
    });
    // Then the goodbye, imminent in both reads: no split, so the rule holds it.
    combineReads({
      ruled: read('imminent'),
      plain: read('imminent'),
      pattern: 'none',
      latest: bye,
      earlier,
      call,
      env: {},
    });
    expect(imminentAgreementShadow(call, last)).toBe('released');
    expect(imminentAgreementShadow(call, bye)).toBe('held');
    expect(imminentAgreementShadow(call, 'a line nobody read')).toBe('unread');
    expect(imminentAgreementShadow(undefined, last)).toBe('unread');
  });
});
