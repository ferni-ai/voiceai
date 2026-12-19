/**
 * A refused number never appears in checkDialableNumber's reason, which callers log and store
 * (#5117). The call read-back names the number in its own words (call-confirm-gate.test.ts).
 */
import { describe, expect, it } from 'vitest';

import { checkDialableNumber, emergencyDialRefusal } from '../dialable-number.js';

const MALFORMED = '12345';
const PREMIUM = '1-900-555-0142';

function reasonOf(raw: string): string {
  const check = checkDialableNumber(raw);
  if (check.ok) throw new Error(`${raw} was dialable`);
  return check.reason;
}

describe('dialable-number refusals hold no number', () => {
  it('a malformed number: the reason has no digits', () => {
    expect(reasonOf(MALFORMED)).toBe("that isn't a valid US phone number");
    expect(reasonOf(MALFORMED)).not.toMatch(/\d/);
  });

  it('a premium-rate number: the reason has no digits', () => {
    expect(reasonOf(PREMIUM)).toBe("that's a premium-rate number, which I won't dial");
    expect(reasonOf(PREMIUM)).not.toMatch(/\d/);
  });

  it('an emergency number keeps its own words, which name the service number', () => {
    expect(checkDialableNumber('9-1-1')).toEqual({
      ok: false,
      reason: emergencyDialRefusal('9-1-1'),
      emergency: true,
    });
  });
});
