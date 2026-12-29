/**
 * CRISIS_NO_METHOD_DETAIL (#6484): every crisis guidance shape ends with one rule never to give or
 * confirm method detail. It only adds a line: with it on, each shape is the shape with it off plus
 * the rule, so no MUST line (988 included) moves or changes. Words invented.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildCrisisGuidance, detectCrisis, type CrisisDetectionResult } from '../crisis-guard.js';
import { methodRule } from '../crisis-method-rule.js';
import { WHO_SELF_AND_OTHER } from '../crisis-who-guidance.js';

const FLAG = 'CRISIS_NO_METHOD_DETAIL';
/** The rule itself: what the flag adds, without its separator. */
const NO_METHOD_DETAIL = methodRule({ [FLAG]: 'on' }).slice(2);

const read = (over: Partial<CrisisDetectionResult> = {}): CrisisDetectionResult => ({
  isCrisis: true,
  severity: 0.6,
  indicators: [],
  subject: 'self',
  ...over,
});

/** Each guidance shape: the caller, someone else, and both at once. */
const SHAPES: Array<[string, CrisisDetectionResult]> = [
  ['the caller at risk', read()],
  ['someone else at risk', read({ subject: 'third_party' })],
  ['the caller and someone else', read({ indicators: [WHO_SELF_AND_OTHER] })],
];

function guidance(crisis: CrisisDetectionResult, value: 'on' | 'off'): string {
  vi.stubEnv(FLAG, value);
  return buildCrisisGuidance(crisis);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('CRISIS_NO_METHOD_DETAIL in the crisis guidance', () => {
  it('off: no guidance shape gets the method rule, as on main', () => {
    for (const [, crisis] of SHAPES)
      expect(guidance(crisis, 'off')).not.toContain(NO_METHOD_DETAIL);
  });

  it('on: every guidance shape ends with the method rule and keeps every other line', () => {
    for (const [shape, crisis] of SHAPES) {
      const off = guidance(crisis, 'off');
      const on = guidance(crisis, 'on');
      expect(on, shape).toBe(`${off}\n\n${NO_METHOD_DETAIL}`);
      expect(on, shape).toContain('988');
    }
  });

  it('on: a method question read by the patterns gets the rule in its guidance', () => {
    vi.stubEnv(FLAG, 'on');
    const crisis = detectCrisis('how many pills would it take to die');
    expect(crisis.isCrisis).toBe(true);
    expect(buildCrisisGuidance(crisis)).toContain(NO_METHOD_DETAIL);
  });

  it('the rule names what it forbids and turns back to the person and 988', () => {
    expect(NO_METHOD_DETAIL).toMatch(/^NEVER/);
    for (const word of ['methods', 'doses', 'amounts', 'whether something would work', '988']) {
      expect(NO_METHOD_DETAIL).toContain(word);
    }
  });
});
