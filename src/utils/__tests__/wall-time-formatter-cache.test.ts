/**
 * wallTimeIn keeps one Intl.DateTimeFormat per zone, and sentWhen reads its day and hour from it.
 * These rows hold the cached answers to what a formatter built fresh for each call says, over the
 * oracle sweep's shape: zones with DST, half-hour and 45-minute offsets, a year at 13-hour steps.
 */
import { describe, expect, it } from 'vitest';

import { wallTimeIn, type WallTime } from '../time-zone.js';

const ZONES = [
  'America/New_York',
  'Europe/London',
  'Asia/Kolkata',
  'Australia/Lord_Howe',
  'Pacific/Chatham',
  'America/St_Johns',
  'UTC',
];
const START = Date.UTC(2026, 0, 1);
const STEPS = Math.ceil((365 * 24) / 13);
const instants = Array.from({ length: STEPS }, (_, i) => new Date(START + i * 13 * 3_600_000));

/** What wallTimeIn said before the cache: a formatter built for this one call. */
function freshWallTime(at: Date, zone: string): WallTime {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(at);
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
  };
}

describe('wallTimeIn with one formatter per zone', () => {
  it('says what a fresh formatter says, for every zone at every step of a year', () => {
    let checked = 0;
    // Zones interleaved per instant, so a cache that mixed up zones would answer for the wrong one
    for (const at of instants) {
      for (const zone of ZONES) {
        expect(wallTimeIn(at, zone)).toEqual(freshWallTime(at, zone));
        checked++;
      }
    }
    expect(checked).toBe(ZONES.length * STEPS);
  });

  it('gives sentWhen the same day and hour as its old per-call formatters (en-CA day, en-US hour)', () => {
    for (const zone of ZONES) {
      for (const at of instants) {
        const [y, m, d] = new Intl.DateTimeFormat('en-CA', { timeZone: zone })
          .format(at)
          .split('-')
          .map(Number);
        const hour =
          Number(
            new Intl.DateTimeFormat('en-US', {
              hour: 'numeric',
              hourCycle: 'h23',
              timeZone: zone,
            }).format(at)
          ) % 24;
        const w = wallTimeIn(at, zone);
        expect([w.year, w.month, w.day, w.hour]).toEqual([y, m, d, hour]);
      }
    }
  });

  it('still throws for a zone the runtime does not know, on every call (nothing cached)', () => {
    const at = new Date(START);
    expect(() => wallTimeIn(at, 'Mars/Olympus_Mons')).toThrow(RangeError);
    expect(() => wallTimeIn(at, 'Mars/Olympus_Mons')).toThrow(RangeError);
  });
});
