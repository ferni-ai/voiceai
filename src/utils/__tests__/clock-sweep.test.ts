/**
 * Every clock reader that takes no arguments gives the same answer at the same local time in every
 * zone, on every day of 2027 and 2028 at 00:30 and 23:30 (sweepClock). The list is SWEPT, checked
 * against the source by the clock census. The second block pins the fixes the sweep found, each
 * one red before its fix, in America/New_York.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SWEPT } from '../../tests/helpers/clock-sweep-registry.js';
import { sweepClock } from '../../tests/helpers/clock-sweep.js';

describe('clock sweep: the same answer at the same local time in every zone', () => {
  it.each(Object.keys(SWEPT))(
    '%s',
    async (key) => {
      const { load, oracle } = SWEPT[key];
      const read = (await load())[key.split('#')[1]];
      expect(read).toBeTypeOf('function');
      const misses = await sweepClock(() => (read as () => unknown)(), oracle);
      expect(misses.slice(0, 3)).toEqual([]);
    },
    60_000
  );
});

describe('fixes the clock sweep found, in America/New_York', () => {
  const hostZone = process.env.TZ;
  /** Fakes the clock at a local time, after asserting the zone's offset then (EST 300, EDT 240). */
  const at = (offset: number, ...parts: [number, number, number, number, number]) => {
    vi.setSystemTime(new Date(...parts));
    expect(new Date().getTimezoneOffset()).toBe(offset);
  };
  beforeEach(() => {
    process.env.TZ = 'America/New_York';
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (hostZone === undefined) delete process.env.TZ;
    else process.env.TZ = hostZone;
  });

  it('daily challenges are keyed by the local date: Friday 1 January 2027 at 23:30', async () => {
    const { getUpcomingChallenges } =
      await import('../../services/musical-you/daily-challenges.js');
    at(300, 2027, 0, 1, 23, 30);
    // The UTC date was already Saturday, so Friday's challenge carried Saturday's key.
    expect(getUpcomingChallenges(undefined, 1)[0]).toMatchObject({
      id: 'daily-2027-01-01',
      date: '2027-01-01',
    });
  });

  it('the week number counts calendar days: 20 March 2027 at 00:30, after spring forward', async () => {
    const { getCurrentWeekNumber } = await import('../../services/rituals/reflection-sunday.js');
    at(240, 2027, 2, 20, 0, 30);
    expect(getCurrentWeekNumber()).toBe(12); // 78 days since 1 January; the lost hour made it 77
  });

  it('a fresh start counts calendar days: 1 April is 31 days from 1 March 2027 at 23:30', async () => {
    const { identifyFreshStarts } =
      await import('../../services/superhuman/life-trajectory-simulator.js');
    at(300, 2027, 2, 1, 23, 30);
    expect(identifyFreshStarts().find((f) => f.landmark === 'new_month')?.daysUntil).toBe(31);
  });

  it('a holiday counts calendar days: Christmas is 7 days from 18 December 2027 at 23:30', async () => {
    const { getUpcomingHolidayMention } =
      await import('../../services/intelligence/cultural-awareness.js');
    at(300, 2027, 11, 18, 23, 30);
    vi.spyOn(Math, 'random').mockReturnValue(0); // the mention that says the count
    expect(getUpcomingHolidayMention()).toBe('Christmas is coming up in 7 days!');
  });
});
