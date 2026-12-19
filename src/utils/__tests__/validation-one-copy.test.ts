/**
 * The phone and email checks live once, in utils/validation.ts; tools/validation.ts
 * re-exports them for its ~25 tool callers (#4900). Both import paths must reach the
 * same function, so a fix to one reaches every caller.
 */
import { describe, expect, it } from 'vitest';

import * as tools from '../../tools/validation.js';
import * as utils from '../validation.js';

const SHARED = ['isValidEmail', 'isValidPhone', 'normalizePhone', 'sanitizePhoneForLog'] as const;

describe('validation: one implementation behind both import paths', () => {
  it.each(SHARED)('%s is the same function through tools/ and utils/', (name) => {
    expect(tools[name]).toBe(utils[name]);
  });

  it.each([
    ['tools', tools.isValidPhone],
    ['utils', utils.isValidPhone],
  ] as const)(
    'isValidPhone through %s: E.164 and US formats pass, short numbers fail',
    (_, isValidPhone) => {
      expect(isValidPhone('+15555550123')).toBe(true);
      expect(isValidPhone('(555) 555-0123')).toBe(true);
      expect(isValidPhone('555-0123')).toBe(false);
    }
  );

  it.each([
    ['tools', tools.normalizePhone],
    ['utils', utils.normalizePhone],
  ] as const)('normalizePhone through %s: a 10-digit US number gains +1', (_, normalizePhone) => {
    expect(normalizePhone('555 555 0123')).toBe('+15555550123');
  });
});
