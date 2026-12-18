/**
 * timeContext runs on the turn path. With no known zone, an instant that isn't a finite time wrote
 * "Today is Invalid Date (UTC)." before #4792 (toLocaleDateString); the per-zone formatter throws
 * a RangeError for it instead. The prompt keeps main's line rather than throwing mid-turn.
 */
import { describe, expect, it } from 'vitest';

import { timeContext } from '../time-context.js';

describe('timeContext with an invalid instant and no known zone', () => {
  it.each([undefined, 'Mars/Olympus'])(
    'writes "Invalid Date" as before #4792 (zone %s)',
    (zone) => {
      expect(timeContext(new Date(Number.NaN), zone)).toContain('Today is Invalid Date (UTC).');
    }
  );

  it('a valid instant is unchanged: the UTC date', () => {
    expect(timeContext(new Date('2026-10-10T12:00:00Z'))).toContain(
      'Today is Saturday, October 10, 2026 (UTC).'
    );
  });
});
