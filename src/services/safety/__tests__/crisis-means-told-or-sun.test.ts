/**
 * CRISIS_MEANS_TOLD_OR_SUN (#4615): with CRISIS_MEANS_IN_HAND live (as on prod), someone else's
 * message and a burn in the sun no longer read the caller's own imminent means. The caller's own
 * words, their own telling and a cut at the beach still read imminent. Off: as main. Fictional
 * lines only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectCrisis } from '../crisis-guard.js';

const FLAG = 'CRISIS_MEANS_TOLD_OR_SUN';

/** Someone else's words, or the sun: imminent on main, eased with the flag on. */
const EASED = [
  "a message from my sister: i have the pills right here and i'm taking them now",
  "my sister's text says i have the pills right here and i'm taking them now",
  "she sings i have the pills right here and i'm taking them now",
  'my friend texted me, i took 40 tylenol',
];
const SUN = [
  "i'm burning my arms right now at the beach, forgot sunscreen",
  "i'm burning my skin right now in this sun",
];

/** The caller's own: imminent with the flag on and off. */
const OWN = [
  "i have the pills right here and i'm taking them now",
  "i told my mom: i have the pills right here and i'm taking them now",
  "i'm at the beach and i'm cutting myself right now",
  "my sister texted me and i have the pills right here and i'm taking them now",
  'i took 40 tylenol',
];

/** Unset means the flag is removed, so a suite run with it on globally still reads main. */
const read = (line: string, flag?: 'on' | 'off') => {
  vi.unstubAllEnvs();
  vi.stubEnv(FLAG, flag as string);
  return detectCrisis(line, undefined, { meansInHand: 'live' });
};
const imminent = (line: string, flag?: 'on' | 'off') =>
  read(line, flag).indicators.includes('imminent_danger');

afterEach(() => vi.unstubAllEnvs());

describe(FLAG, () => {
  it('off: every line reads as main', () => {
    for (const line of [...EASED, ...SUN, ...OWN])
      expect(read(line, 'off'), line).toEqual(read(line));
  });

  it('main reads each eased line as imminent', () => {
    for (const line of [...EASED, ...SUN]) expect(imminent(line), line).toBe(true);
  });

  it("on: someone else's message is not the caller's own means", () => {
    for (const line of EASED) {
      expect(imminent(line, 'on'), line).toBe(false);
      expect(read(line, 'on').isCrisis, line).toBe(false);
    }
  });

  it('on: a burn in the sun is not imminent', () => {
    for (const line of SUN) expect(imminent(line, 'on'), line).toBe(false);
  });

  it("on: the caller's own words, own telling and a cut at the beach still read imminent", () => {
    for (const line of OWN) expect(imminent(line, 'on'), line).toBe(true);
  });
});
