/** The gap between two eval calls' starts, in words a judge can check dates against (#4558 part 1). */
import { describe, expect, it } from 'vitest';

import { earlierCallGap } from '../earlier-call-gap.mjs';

const NY = 'America/New_York';
const at = (iso) => Date.parse(iso);

describe('earlierCallGap', () => {
  it('says minutes, and the weekday and date of the earlier call, when both fall on one day', () => {
    // 10:00 and 10:12 on Friday 27 Nov in New York (EST)
    expect(earlierCallGap(at('2026-11-27T15:00:00Z'), at('2026-11-27T15:12:00Z'), NY)).toBe(
      '12 minutes earlier, the same day (Friday 2026-11-27)'
    );
    expect(earlierCallGap(at('2026-11-27T15:00:00Z'), at('2026-11-27T15:01:30Z'), NY)).toBe(
      '1 minute earlier, the same day (Friday 2026-11-27)'
    );
    expect(earlierCallGap(at('2026-11-27T15:00:00Z'), at('2026-11-27T15:00:40Z'), NY)).toBe(
      'less than a minute earlier, the same day (Friday 2026-11-27)'
    );
    expect(earlierCallGap(at('2026-11-27T15:00:00Z'), at('2026-11-27T15:00:00Z'), NY)).toBe(
      'less than a minute earlier, the same day (Friday 2026-11-27)'
    );
  });

  it('says whole hours for a gap of an hour or more on the same day', () => {
    // 09:00 and 15:30 on Friday 27 Nov in New York
    expect(earlierCallGap(at('2026-11-27T14:00:00Z'), at('2026-11-27T20:30:00Z'), NY)).toBe(
      '6 hours earlier, the same day (Friday 2026-11-27)'
    );
    expect(earlierCallGap(at('2026-11-27T14:00:00Z'), at('2026-11-27T15:20:00Z'), NY)).toBe(
      '1 hour earlier, the same day (Friday 2026-11-27)'
    );
  });

  it('counts calendar days in the given zone, so 20 minutes across midnight is the day before', () => {
    // 23:50 Friday and 00:10 Saturday in New York; the same two instants fall on one UTC day
    const before = at('2026-11-28T04:50:00Z');
    const after = at('2026-11-28T05:10:00Z');
    expect(earlierCallGap(before, after, NY)).toBe(
      '20 minutes earlier, the day before (Friday 2026-11-27)'
    );
    expect(earlierCallGap(before, after, 'UTC')).toBe(
      '20 minutes earlier, the same day (Saturday 2026-11-28)'
    );
  });

  it('counts a 23- or 25-hour DST day as one day, and days across DST by date, not by 24-hour blocks', () => {
    // Noon to noon across the March change (23 h) and the November change (25 h) in New York
    expect(earlierCallGap(at('2026-03-07T17:00:00Z'), at('2026-03-08T16:00:00Z'), NY)).toBe(
      '23 hours earlier, the day before (Saturday 2026-03-07)'
    );
    expect(earlierCallGap(at('2026-10-31T16:00:00Z'), at('2026-11-01T17:00:00Z'), NY)).toBe(
      '25 hours earlier, the day before (Saturday 2026-10-31)'
    );
    // Friday noon to Monday noon across the March change: 71 hours, three dates apart
    expect(earlierCallGap(at('2026-03-06T17:00:00Z'), at('2026-03-09T16:00:00Z'), NY)).toBe(
      '3 days before (Friday 2026-03-06)'
    );
  });

  it('gives null for a missing or non-finite start, starts out of order, or a missing or unknown zone', () => {
    const t = at('2026-11-27T15:00:00Z');
    for (const bad of [
      undefined,
      null,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      '1764255600000',
      '2026-11-27T15:00:00Z',
      8.64e15 + 1,
    ]) {
      expect(earlierCallGap(bad, t, NY)).toBeNull();
      expect(earlierCallGap(t, bad, NY)).toBeNull();
    }
    expect(earlierCallGap(t + 60_000, t, NY)).toBeNull();
    for (const zone of [undefined, null, '', 'Mars/Olympus_Mons', 42]) {
      expect(earlierCallGap(t, t + 60_000, zone)).toBeNull();
    }
  });
});
