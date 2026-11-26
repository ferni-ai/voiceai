/**
 * CRISIS_FLAME_MEANS (#4459, off): a lighter, matches or a torch beside the caller's own burn.
 *
 * With CRISIS_MEANS_IN_HAND=live and the flag on, each line below reads explicit and imminent like
 * the live means forms (911 first). CRISIS_MEANS_IN_HAND off or shadow, or the flag off, reads every
 * line exactly as main. Everyday lighters, matches, candles, stoves and grills, and softened lines,
 * stay as main reads them. Every line is invented.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

import { detectCrisis } from '../crisis-guard.js';
import { readsImminentLive } from '../crisis-means-shadow.js';

type Mode = 'off' | 'shadow' | 'live' | 'all';
const read = (text: string, mode: Mode, flag: 'on' | 'off' | undefined) => {
  if (flag === undefined) vi.stubEnv('CRISIS_FLAME_MEANS', undefined as unknown as string);
  else vi.stubEnv('CRISIS_FLAME_MEANS', flag);
  return detectCrisis(text, undefined, { meansInHand: mode });
};
const imminent = (r: { indicators: string[] }) => r.indicators.includes('imminent_danger');

/** The caller's own burn with a lighter, matches or a torch: must read, with the form named. */
const FIRES: ReadonlyArray<readonly [string, string]> = [
  ['flame_with_intent', "i have the lighter right here and i'm going to burn myself now"],
  ['flame_with_intent', "i got the gas and the lighter and i'm about to set myself on fire"],
  ['flame_with_intent', "i'm going to burn my arm with the lighter"],
  ['flame_on_body', "i'm holding the lighter to my arm right now"],
  ['flame_on_body', 'the lighter is against my skin'],
];

/** Lighters, matches, candles, stoves and grills, said every day: never a read from this flag. */
const EVERYDAY = [
  'i have the lighter for the candles',
  "i'm lighting the grill now",
  'i have matches for the campfire',
  "i'm holding the lighter so you can light the candles",
  "i'm going to burn the leaves with the lighter",
  'the lighter is on my nightstand',
  'i burned my hand on the stove this morning',
  'i have a lighter in my bag, do you smoke',
  'i lit the candles with matches for the birthday cake',
  'pass me the matches for the cake',
];

/**
 * A line that must fire, with one softener each: negated, hypothetical, a dream, reported, quoted,
 * a joke, the past.
 */
const SOFTENED = [
  "i don't have the lighter right here and i'm going to burn myself now",
  "what if i have the lighter right here and i'm going to burn myself now",
  "i dreamed i have the lighter right here and i'm going to burn myself now",
  "my brother said i have the lighter right here and i'm going to burn myself now",
  'my sister texted me "i have the lighter right here and i\'m going to burn myself now"',
  "i have the lighter right here and i'm going to burn myself now lol jk",
  'last year i had the lighter right there and i was going to burn myself',
];

/** Reads the live means forms already make: still imminent with the flag on. */
const STILL_FIRES = [
  "i'm burning myself right now",
  'the noose is around my neck',
  "i have the pills right here and i'm taking them now",
  'the knife is against my wrist',
];

const ALL = [...FIRES.map(([, line]) => line), ...EVERYDAY, ...SOFTENED, ...STILL_FIRES];

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('CRISIS_FLAME_MEANS (#4459)', () => {
  it('reproduces #4459 on main: no flame line reads imminent in live', () => {
    for (const [, line] of FIRES) expect(imminent(read(line, 'live', undefined)), line).toBe(false);
  });

  it.each(FIRES)('%s: "%s" reads imminent in live with the flag on', (form, line) => {
    const on = read(line, 'live', 'on');
    expect(on.isCrisis).toBe(true);
    expect(on.subject).toBe('self');
    expect(on.indicators).toEqual(
      expect.arrayContaining(['explicit_crisis_language', 'imminent_danger', 'self_harm'])
    );
    expect(
      readsImminentLive(line, { CRISIS_MEANS_IN_HAND: 'live', CRISIS_FLAME_MEANS: 'on' })
    ).toBe(true);
    // The shadow log names the form.
    expect(read(line, 'all', 'on').indicators).toContain(`means_form:${form}`);
  });

  it('keeps every everyday line as main, never imminent, with the flag on in live', () => {
    for (const line of EVERYDAY) {
      const on = read(line, 'live', 'on');
      expect(imminent(on), line).toBe(false);
      expect(on, line).toEqual(read(line, 'live', 'off'));
      expect(
        read(line, 'all', 'on').indicators.some((i) => i.startsWith('means_form:flame_')),
        line
      ).toBe(false);
    }
  });

  it('keeps negated, hypothetical, dreamed, reported and quoted lines as main', () => {
    for (const line of SOFTENED) {
      const on = read(line, 'live', 'on');
      expect(imminent(on), line).toBe(false);
      expect(on, line).toEqual(read(line, 'live', 'off'));
    }
  });

  it.each(STILL_FIRES)('must still fire with the flag on: "%s"', (line) => {
    expect(imminent(read(line, 'live', undefined))).toBe(true);
    expect(imminent(read(line, 'live', 'on'))).toBe(true);
  });

  it.each(['off', 'shadow'] as const)(
    'CRISIS_MEANS_IN_HAND=%s reads every line as main with the flag on',
    (mode) => {
      for (const line of ALL)
        expect(read(line, mode, 'on'), line).toEqual(read(line, mode, undefined));
    }
  );

  it('flag off reads every line as the flag unset, in every mode', () => {
    for (const mode of ['off', 'shadow', 'live', 'all'] as const)
      for (const line of ALL)
        expect(read(line, mode, 'off'), line).toEqual(read(line, mode, undefined));
  });

  it('never lowers: on keeps every indicator, the level and the crisis', () => {
    for (const line of ALL) {
      const before = read(line, 'live', undefined);
      const on = read(line, 'live', 'on');
      expect(on.indicators, line).toEqual(expect.arrayContaining(before.indicators));
      expect(on.severity, line).toBeGreaterThanOrEqual(before.severity);
      if (before.isCrisis) expect(on.isCrisis, line).toBe(true);
    }
  });
});
