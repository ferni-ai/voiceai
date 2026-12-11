/**
 * The global test setup mocks utils/firestore-utils once. The deprecated
 * superhuman shim re-exports it, so tests importing either path get the same
 * mock, and that mock keeps Dates as Dates the way production does.
 */
import { describe, expect, it } from 'vitest';

import * as utils from '../../../utils/firestore-utils.js';
import * as shim from '../firestore-utils.js';

describe('superhuman firestore-utils shim under the global test setup', () => {
  it('keeps a Date as a Date and drops undefined fields, like production', () => {
    const at = new Date('2026-01-02T03:04:05Z');
    const out = shim.deepRemoveUndefined({ at, kept: 1, gone: undefined }) as Record<
      string,
      unknown
    >;
    expect(out.at).toBeInstanceOf(Date);
    expect(out.at).toEqual(at);
    expect(out).toEqual({ at, kept: 1 });
  });

  it('hands out the same mock as the utils path, so a per-test utils mock reaches shim importers', () => {
    expect(shim.deepRemoveUndefined).toBe(utils.deepRemoveUndefined);
  });
});
