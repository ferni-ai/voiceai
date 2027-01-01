/**
 * A number written with another country code is never dialled as a US number. Nine dial
 * paths once stripped the "+" and put "+1" in front, so "+46 8 123 4567" (Stockholm) rang
 * +1 468-123-4567, a stranger in the US, and "+44 20 7946 0958" became an invalid +1 number.
 */
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

import { toE164 } from '../../services/outreach/checkin-replies.js';
import { checkDialableNumber } from '../dialable-number.js';

describe('checkDialableNumber never re-reads a foreign number as +1', () => {
  it.each(['+46 8 123 4567', '+44 20 7946 0958', '(+52) 55 1234 5678', '\u200B+46 8 123 4567'])(
    'refuses %s',
    (raw) => {
      expect(checkDialableNumber(raw)).toEqual({
        ok: false,
        reason: "that isn't a US phone number",
        emergency: false,
      });
    }
  );

  it.each([
    ['+1 (727) 555-0142', '+17275550142'],
    ['+ 1 727 555 0142', '+17275550142'],
    ['727-555-0142', '+17275550142'],
    ['1 727 555 0142', '+17275550142'],
  ])('still dials the US number %s as %s', (raw, e164) => {
    expect(checkDialableNumber(raw)).toMatchObject({ ok: true, e164 });
  });
});

describe('the dial paths keep a foreign number as written', () => {
  it('toE164 keeps the country code it was given', () => {
    expect(toE164('+46 8 123 4567')).toBe('+4681234567');
    expect(toE164('+44 20 7946 0958')).toBe('+442079460958');
    expect(toE164('(727) 555-0142')).toBe('+17275550142');
  });

  it('no dial path builds +1 by hand from stripped digits', () => {
    const files = execSync("git grep -l \"startsWith('1') ?\" -- 'src/**/*.ts'", {
      encoding: 'utf8',
      maxBuffer: 1 << 28,
    })
      .split('\n')
      .filter((f) => f && !f.includes('__tests__'));
    const handBuilt = files.filter((f) =>
      /startsWith\('1'\) \? `\+\$\{/.test(readFileSync(f, 'utf8'))
    );
    expect(handBuilt).toEqual([]);
  });
});
