/**
 * The identity phone helpers, pinned byte-for-byte (#4944).
 *
 * Every expected value below was produced by main 64455649's two copies (the identity
 * module and the DI service's own methods), which agreed on every row. The DI service now
 * delegates here, so these rows prove the fold changed no output, and stored lookup keys
 * built from these strings stay the same.
 *
 * Some current outputs are wrong (a 00 or 011 prefix kept as digits, an extension merged
 * into the number, `+` for empty input). They are pinned as they are so this refactor
 * can't move them; #4946 fixes them, and updates these rows on purpose.
 *
 * All numbers are fictional (NANP 555-01xx, the UK 020 7946 drama range, the Australian
 * 0491 570 range).
 */

import { describe, expect, it } from 'vitest';

import { UserIdentificationService } from '../../di/user-identification-di.js';
import {
  formatPhoneForDisplay,
  isValidPhoneNumber,
  normalizePhoneNumber,
} from '../phone-number.js';
import * as identity from '../user-identification.js';

const ROWS: ReadonlyArray<readonly [input: string, us: string, gb: string, valid: boolean]> = [
  ['(202) 555-0123', '+12025550123', '+2025550123', true],
  ['202-555-0123', '+12025550123', '+2025550123', true],
  ['202.555.0123', '+12025550123', '+2025550123', true],
  ['2025550123', '+12025550123', '+2025550123', true],
  ['12025550123', '+12025550123', '+12025550123', true],
  ['1 202 555 0123', '+12025550123', '+12025550123', true],
  ['1-202-555-0123', '+12025550123', '+12025550123', true],
  ['+1 202 555 0123', '+12025550123', '+12025550123', true],
  ['+1 (202) 555-0123', '+12025550123', '+12025550123', true],
  ['+12025550123', '+12025550123', '+12025550123', true],
  ['+44 20 7946 0123', '+442079460123', '+442079460123', true],
  ['+442079460123', '+442079460123', '+442079460123', true],
  ['0044 20 7946 0123', '+00442079460123', '+00442079460123', true],
  ['00442079460123', '+00442079460123', '+00442079460123', true],
  ['011 44 20 7946 0123', '+011442079460123', '+011442079460123', true],
  ['+61 491 570 156', '+61491570156', '+61491570156', true],
  ['+46 8 123 456', '+468123456', '+468123456', true],
  ['+33 1 23 45 67 89', '+33123456789', '+33123456789', true],
  ['202 555 0123 ext. 45', '+202555012345', '+202555012345', true],
  ['202-555-0123 x45', '+202555012345', '+202555012345', true],
  ['tel:+12025550123', '+12025550123', '+12025550123', true],
  ['123', '+123', '+123', false],
  ['555-01', '+55501', '+55501', false],
  ['+1234567890123456789', '+1234567890123456789', '+1234567890123456789', false],
  ['12345678901234567890', '+12345678901234567890', '+12345678901234567890', false],
  ['', '+', '+', false],
  ['   ', '+', '+', false],
  ['\t\n', '+', '+', false],
  ['call me later', '+', '+', false],
  ['+', '+', '+', false],
  ['++12025550123', '++12025550123', '++12025550123', false],
  ['1+2025550123', '+1+2025550123', '+1+2025550123', false],
];

const di = new UserIdentificationService({
  store: { getProfile: async () => null, saveProfile: async () => {} },
});

describe('identity phone helpers: main 64455649 outputs, byte-equal', () => {
  it.each(ROWS)('normalizePhoneNumber(%j) for US and GB', (input, us, gb) => {
    expect(normalizePhoneNumber(input)).toBe(us);
    expect(normalizePhoneNumber(input, 'US')).toBe(us);
    expect(normalizePhoneNumber(input, 'GB')).toBe(gb);
  });

  it.each(ROWS)('isValidPhoneNumber(%j)', (input, _us, _gb, valid) => {
    expect(isValidPhoneNumber(input)).toBe(valid);
  });

  it.each(ROWS)('the DI service gives the same outputs for %j', (input, us, gb, valid) => {
    expect(di.normalizePhoneNumber(input)).toBe(us);
    expect(di.normalizePhoneNumber(input, 'GB')).toBe(gb);
    expect(di.isValidPhoneNumber(input)).toBe(valid);
  });

  it('user-identification re-exports the same functions, not copies', () => {
    expect(identity.normalizePhoneNumber).toBe(normalizePhoneNumber);
    expect(identity.isValidPhoneNumber).toBe(isValidPhoneNumber);
    expect(identity.formatPhoneForDisplay).toBe(formatPhoneForDisplay);
    expect(identity.default.normalizePhoneNumber).toBe(normalizePhoneNumber);
  });

  it('formatPhoneForDisplay keeps its US and non-US forms', () => {
    expect(formatPhoneForDisplay('202-555-0123')).toBe('(202) 555-0123');
    expect(formatPhoneForDisplay('+1 (202) 555-0123')).toBe('(202) 555-0123');
    expect(formatPhoneForDisplay('+44 20 7946 0123')).toBe('+442079460123');
  });
});
