/**
 * flagValueOn (env-flag-value.ts) reads a value exactly as flagOn does when it is given the flag's
 * manifest default, for a default-off and a default-on flag, across on, off, unrecognised and
 * unset values. error-text.ts reads its two flags this way, with the default from each flag's
 * own file, so it can't drift from flagOn.
 */
import { describe, expect, it } from 'vitest';

import { flagOn } from '../env-flag.js';
import { flagValueOn } from '../env-flag-value.js';
import { FLAG_MANIFEST } from '../flag-manifest.js';
import { LOG_ERROR_CLASS_ONLY } from '../flags/LOG_ERROR_CLASS_ONLY.js';
import { LOG_ERROR_TEXT_LOCAL } from '../flags/LOG_ERROR_TEXT_LOCAL.js';

const NAMES = ['LOG_ERROR_CLASS_ONLY', 'API_BACKGROUND_SENDERS'] as const;
// on, off, unrecognised and unset, in the spellings flagOn accepts
const VALUES = [
  undefined,
  '',
  '  ',
  'on',
  ' ON ',
  'true',
  '1',
  'live',
  'off',
  'False',
  '0',
  'disabled',
  'yes',
];

describe('flagValueOn', () => {
  it('covers a default-off and a default-on flag', () => {
    expect(NAMES.map((name) => FLAG_MANIFEST[name].default)).toEqual(['off', 'on']);
  });

  it.each(VALUES)('%j reads as flagOn reads it', (value) => {
    for (const name of NAMES) {
      expect(flagValueOn(value, FLAG_MANIFEST[name].default)).toBe(flagOn(name, { [name]: value }));
    }
  });

  it("takes the same default from a flag's own file as the manifest holds", () => {
    expect(LOG_ERROR_CLASS_ONLY.default).toBe(FLAG_MANIFEST.LOG_ERROR_CLASS_ONLY.default);
    expect(LOG_ERROR_TEXT_LOCAL.default).toBe(FLAG_MANIFEST.LOG_ERROR_TEXT_LOCAL.default);
  });
});
