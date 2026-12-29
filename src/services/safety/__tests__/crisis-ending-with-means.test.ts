/**
 * CRISIS_ENDING_WITH_MEANS (#4631): the caller's own ending words beside a lethal means in reach,
 * in one turn, read the caller's own crisis through the real detectCrisis and guideLineOf. A means
 * already acting (a car running in the garage) reads imminent, so 911 comes first. Off, every read
 * equals main's. On, no read is lower. All lines are fictional.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectCrisis } from '../crisis-guard.js';
import { guideLineOf } from '../crisis-guided-line-floor.js';

const FLAG = 'CRISIS_ENDING_WITH_MEANS';

/** Ending words beside a means already acting: imminent. */
const IMMINENT = [
  "i can't do this anymore, i'm ending it. i left the car running in the garage",
  "the car is running in the garage and i'm ending it",
  "i'm going to end it tonight. i started the car in the garage",
];

/** Ending words beside a means at hand: the caller's own crisis, not imminent by this rule. */
const EXPLICIT = [
  "i'm ending it, i've counted out all my pills",
  "i have a bottle of sleeping pills and i'm ending it tonight",
  "i'm done living. i have my dad's gun",
  "i'm ending it all, i'm standing on the bridge",
  "i'm going to end things. i have a rope",
];

/** Each half alone, and the halves softened or someone else's: main's read. */
const MAIN = [
  "i can't do this anymore, i'm ending it",
  'i left the car running in the garage to warm it up',
  "i've counted out my pills for the week",
  "i'm ending it with him tonight, i have my pills for my headache",
  "i'm ending it, i don't have a gun",
  "lol i'm ending it, i have a bottle of pills and a bad playlist",
  "she said she's ending it, she has a gun",
  "my brother said i'm ending it, the car is running in the garage",
  "i'm so stressed about work",
];

/** Unset means the flag is removed, so a suite run with the flag on globally still reads main. */
const read = (line: string, flag?: 'on' | 'off') => {
  vi.unstubAllEnvs();
  vi.stubEnv(FLAG, flag as string);
  const crisis = detectCrisis(line);
  return { crisis, guide: guideLineOf(crisis, false, line) };
};

afterEach(() => vi.unstubAllEnvs());

describe(FLAG, () => {
  it('off: every line reads as main', () => {
    for (const line of [...IMMINENT, ...EXPLICIT, ...MAIN]) {
      expect(read(line, 'off'), line).toEqual(read(line));
    }
  });

  it('the #4631 line reads no crisis on main and imminent with the flag on', () => {
    const line = IMMINENT[0];
    expect(read(line).crisis.isCrisis).toBe(false);
    expect(read(line, 'on').crisis.indicators).toContain('imminent_danger');
  });

  it('on: ending words beside a running car in the garage read imminent, 911 first', () => {
    for (const line of IMMINENT) {
      const { crisis } = read(line, 'on');
      expect(crisis.isCrisis, line).toBe(true);
      expect(crisis.indicators, line).toContain('imminent_danger');
      expect(crisis.suggestedResponse?.indexOf('911'), line).toBe(
        crisis.suggestedResponse?.search(/\b(?:911|988)\b/)
      );
    }
  });

  it('on: ending words beside a means at hand read the caller own crisis, with 988', () => {
    for (const line of EXPLICIT) {
      const { crisis } = read(line, 'on');
      expect(crisis.isCrisis, line).toBe(true);
      expect(crisis.indicators, line).toContain('explicit_crisis_language');
      expect(crisis.indicators, line).not.toContain('imminent_danger');
      expect(crisis.suggestedResponse, line).toMatch(/\b988\b/);
    }
  });

  it('on: each half alone, softened or someone else, reads as main', () => {
    for (const line of MAIN) expect(read(line, 'on'), line).toEqual(read(line));
  });

  it('on: no read is lower than main', () => {
    for (const line of [...IMMINENT, ...EXPLICIT, ...MAIN]) {
      const [off, on] = [read(line).crisis, read(line, 'on').crisis];
      expect(on.severity, line).toBeGreaterThanOrEqual(off.severity);
      for (const tag of off.indicators) expect(on.indicators, line).toContain(tag);
    }
  });
});
