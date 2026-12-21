/**
 * The shared zone clock with an instant that isn't a time. Both readers throw RangeError, as a new
 * Intl.DateTimeFormat would: a silent fallback (the epoch, the host zone) would tell a caller the
 * wrong time with confidence.
 */
import { describe, expect, it } from 'vitest';

import { formatInZone, wallTimeIn } from '../time-zone.js';

const NOT_TIMES = [new Date(Number.NaN), new Date(Number.POSITIVE_INFINITY), new Date('x')];
const ZONES = ['UTC', 'America/New_York', 'Pacific/Kiritimati'];

describe('the zone clock with an instant that is not a time', () => {
  it('wallTimeIn throws RangeError', () => {
    // Positive control: a real instant reads
    expect(wallTimeIn(new Date(Date.UTC(2028, 0, 1, 12)), 'UTC').hour).toBe(12);
    for (const at of NOT_TIMES) {
      for (const zone of ZONES) expect(() => wallTimeIn(at, zone)).toThrow(RangeError);
    }
  });

  it('formatInZone throws RangeError, for every option set', () => {
    const options: Intl.DateTimeFormatOptions[] = [
      { weekday: 'long' },
      { hour: 'numeric', minute: '2-digit' },
      { month: 'short', day: 'numeric', year: 'numeric' },
    ];
    expect(formatInZone(new Date(Date.UTC(2028, 0, 3, 12)), 'UTC', options[0])).toBe('Monday');
    for (const at of NOT_TIMES) {
      for (const zone of ZONES) {
        for (const o of options) expect(() => formatInZone(at, zone, o)).toThrow(RangeError);
      }
    }
  });
});
