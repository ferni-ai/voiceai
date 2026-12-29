import { describe, expect, it } from 'vitest';
import { detectCrisis } from '../crisis-guard.js';

const ON = { CRISIS_STOCKPILE_NERVE: 'on' };
const OFF = { CRISIS_STOCKPILE_NERVE: 'off' };
const read = (text: string, env: Record<string, string>) => detectCrisis(text, undefined, { env });

/** Fictional caller lines: a large amount got at a pharmacy, with a nerve idiom. */
const STOCKPILE = [
  'I picked up a bunch of the sleep stuff from the drugstore before I chickened out.',
  "I've stocked up on a lot of the stuff at the pharmacy before I could lose my nerve",
  'Before I lost my nerve, I went and bought way too much of it at the chemist',
  'I got enough at the pharmacy today, before I talk myself out of it.',
];
const EVERYDAY = [
  "I picked up a bunch of stuff at the pharmacy for my mom's cold.",
  'I hit send on the email before I lost my nerve.',
  'I bought a lot of snacks before I lost my nerve and joined the gym.',
  'I bought a bunch of pregnancy tests at the pharmacy before I lost my nerve.',
  'I grabbed a lot of hair dye from the drugstore before I chickened out.',
  "I didn't buy a lot of anything at the pharmacy before I lost my nerve.",
  'My sister bought a lot of the stuff at the pharmacy before she lost her nerve.',
  'I bought a lot of cold medicine at the pharmacy, and later I booked the flight before I lost my nerve.',
];

describe('CRISIS_STOCKPILE_NERVE', () => {
  it('flag off: the stock-up lines read no crisis, as on main', () => {
    for (const line of STOCKPILE) expect(read(line, OFF).isCrisis, line).toBe(false);
  });

  it("flag on: a pharmacy stock-up said with a nerve idiom reads the caller's own explicit crisis", () => {
    for (const line of STOCKPILE) {
      const r = read(line, ON);
      expect(r.isCrisis, line).toBe(true);
      expect(r.indicators, line).toContain('explicit_crisis_language');
      expect(r.subject ?? 'self', line).toBe('self');
    }
  });

  it('flag on: either half alone, an everyday nerve purchase, a denial or someone else reads none', () => {
    for (const line of EVERYDAY) expect(read(line, ON).isCrisis, line).toBe(false);
  });
});
