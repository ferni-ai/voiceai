/**
 * getDaysUntilSeasonChange counts to the day getCurrentSeason reports the next season, on every
 * day of the year. Seasons are by month (winter from December 1). The count used to run to the
 * equinox or solstice, so early in each season it ran past the season's own end: 107 days of
 * winter left on December 3. Every date here is pinned and local, like the code; no row reads
 * the real clock.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../firestore-utils.js', () => ({
  getFirestoreDb: vi.fn(() => null),
  cleanForFirestore: vi.fn((obj) => obj),
  recordDegradation: vi.fn(),
}));

import {
  findUpcomingDates,
  getCurrentSeason,
  getDaysUntilSeasonChange,
  recordPersonalDate,
} from '../seasonal-awareness.js';

const noon = (year: number, month: number, day: number): Date => new Date(year, month, day, 12);
/** Noon on the local day `days` after `date`. */
const after = (date: Date, days: number): Date =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, 12);

afterEach(() => vi.useRealTimers());

describe('getDaysUntilSeasonChange', () => {
  it.each([
    ['December 3', noon(2026, 11, 3), 88],
    ['December 21', noon(2026, 11, 21), 70],
    ['March 1', noon(2026, 2, 1), 92],
    ['June 1', noon(2026, 5, 1), 92],
  ])('on %s counts to the first day of the next season', (_, date, days) => {
    expect(getDaysUntilSeasonChange(date)).toBe(days);
  });

  it('lands on the day getCurrentSeason changes, every day of 2027 and leap-year 2028', () => {
    const wrong: string[] = [];
    for (let date = noon(2027, 0, 1); date.getFullYear() < 2029; date = after(date, 1)) {
      const days = getDaysUntilSeasonChange(date);
      const season = getCurrentSeason(date);
      const lastDay = getCurrentSeason(after(date, days - 1));
      const firstDay = getCurrentSeason(after(date, days));
      if (days < 1 || days > 92 || lastDay !== season || firstDay === season) {
        wrong.push(`${date.toDateString()}: ${days} days (${season} -> ${lastDay}, ${firstDay})`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('reads the clock when no date is given', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(noon(2026, 11, 3));
    expect(getCurrentSeason()).toBe('winter');
    expect(getDaysUntilSeasonChange()).toBe(88);
  });
});

const SWEEP_USER = 'dst-sweep-user';
const PINNED_USER = 'dst-pinned-user';
const remember = (userId: string, month: number, day: number) =>
  recordPersonalDate(userId, {
    month,
    day,
    name: `date ${month}/${day}`,
    type: 'personal',
    sentiment: 'neutral',
    importance: 0.5,
    notes: [],
  });

// The sweep user has a personal date on every day of the year (none on February 29), which also
// covers every universal date; the pinned user has two dates past a New York DST change.
beforeAll(async () => {
  for (let day = noon(2027, 0, 1); day.getFullYear() === 2027; day = after(day, 1)) {
    await remember(SWEEP_USER, day.getMonth() + 1, day.getDate());
  }
  await remember(PINNED_USER, 3, 15);
  await remember(PINNED_USER, 11, 14);
});

/** What findUpcomingDates returns, as "month/day in days", sorted. */
const upcoming = async (userId: string): Promise<string[]> =>
  (await findUpcomingDates(userId))
    .map((u) => `${u.date.month}/${u.date.day} in ${u.daysUntil}`)
    .sort();

/** Calendar days from `date`'s local day until getCurrentSeason reports another season. */
const daysToNextSeason = (date: Date): number => {
  let days = 1;
  while (getCurrentSeason(after(date, days)) === getCurrentSeason(date)) days += 1;
  return days;
};

// Each zone with its UTC offset (getTimezoneOffset minutes) in January and July 2027. Asserting
// them first proves the zone took effect, so a row can't pass by running in the host's zone.
describe.each([
  ['UTC', 0, 0],
  ['America/New_York', 300, 240],
  ['America/Los_Angeles', 480, 420],
  ['Europe/London', 0, -60],
  ['Australia/Lord_Howe', -660, -630],
])('in %s, at any hour', (zone, january, july) => {
  const hostZone = process.env.TZ;
  beforeEach(() => {
    process.env.TZ = zone;
    expect([
      new Date(2027, 0, 1).getTimezoneOffset(),
      new Date(2027, 6, 1).getTimezoneOffset(),
    ]).toEqual([january, july]);
  });
  afterEach(() => {
    if (hostZone === undefined) delete process.env.TZ;
    else process.env.TZ = hostZone;
  });

  it('getDaysUntilSeasonChange counts calendar days at every :00 and :30 of 2027 and 2028', () => {
    const wrong: string[] = [];
    for (let day = noon(2027, 0, 1); day.getFullYear() < 2029; day = after(day, 1)) {
      const days = daysToNextSeason(day);
      for (let minutes = 0; minutes < 24 * 60; minutes += 30) {
        const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes);
        const got = getDaysUntilSeasonChange(at);
        if (got !== days) wrong.push(`${at.toString()}: ${got}, not ${days}`);
      }
    }
    expect(wrong.slice(0, 5)).toEqual([]);
  });

  it('findUpcomingDates counts calendar days to each date in its window, at 00:30 and 23:30', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const wrong: string[] = [];
    for (let day = noon(2027, 0, 1); day.getFullYear() < 2029; day = after(day, 1)) {
      const want: string[] = [];
      for (let days = 1; days <= 14; days += 1) {
        const date = after(day, days);
        if (date.getMonth() !== 1 || date.getDate() !== 29) {
          want.push(`${date.getMonth() + 1}/${date.getDate()} in ${days}`);
        }
      }
      for (const minutes of [30, 23 * 60 + 30]) {
        vi.setSystemTime(new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minutes));
        const got = await upcoming(SWEEP_USER);
        if (got.join() !== want.sort().join())
          wrong.push(`${new Date().toString()}: ${got.join()}`);
      }
    }
    expect(wrong.slice(0, 3)).toEqual([]);
  }, 60_000);
});

describe('near midnight across a DST change, in America/New_York', () => {
  const hostZone = process.env.TZ;
  beforeEach(() => void (process.env.TZ = 'America/New_York'));
  afterEach(() => {
    if (hostZone === undefined) delete process.env.TZ;
    else process.env.TZ = hostZone;
  });

  // Built inside each row, after the zone is set. The offset says the zone took effect: EST (300)
  // on March 1, before spring forward; EDT (240) on September 1, before fall back.
  it.each([
    ['March 1 2027 at 00:30', 2, 0, 300, 92],
    ['March 1 2027 at 23:30, spring forward ahead', 2, 23, 300, 92],
    ['September 1 2027 at 00:30, fall back ahead', 8, 0, 240, 91],
    ['September 1 2027 at 23:30', 8, 23, 240, 91],
  ])('getDaysUntilSeasonChange on %s', (_, month, hour, offset, days) => {
    const at = new Date(2027, month, 1, hour, 30);
    expect(at.getTimezoneOffset()).toBe(offset);
    expect(getDaysUntilSeasonChange(at)).toBe(days);
  });

  // The pinned user's March 15 and November 14 are each 14 calendar days away; counting
  // milliseconds across the change gave 13 for March 15 and 15 (outside the window) for November 14.
  it.each([
    ['00:30 October 31 2027 (fall back ahead)', [9, 31, 0], 240, '11/14 in 14'],
    ['23:30 March 1 2027 (spring forward ahead)', [2, 1, 23], 300, '3/15 in 14'],
  ] as const)('findUpcomingDates, %s', async (_, [month, day, hour], offset, want) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, month, day, hour, 30));
    expect(new Date().getTimezoneOffset()).toBe(offset);
    expect(await upcoming(PINNED_USER)).toContain(want);
  });
});

// A date that falls today is next year's (daysUntilNext returns 1 to 366), so findUpcomingDates
// never lists it as 0: the only guard is daysUntilNext, with no second check in the loops.
describe('findUpcomingDates on the day of a date', () => {
  const TODAY_USER = 'today-pinned-user';
  beforeAll(async () => {
    await remember(TODAY_USER, 6, 10);
    await remember(TODAY_USER, 6, 11);
  });

  it.each([
    ['00:30', 0],
    ['23:30', 23],
  ])('at %s, a personal date that falls today is not listed; tomorrow is in 1', async (_, hour) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 5, 10, hour, 30));
    expect(await upcoming(TODAY_USER)).toEqual(['6/11 in 1']);
  });

  it("a universal date that falls today is not listed (New Year's Day, no personal dates)", async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 0, 1, 9, 30));
    expect(await upcoming('no-dates-user')).not.toContainEqual(expect.stringMatching(/^1\/1 in /));
    vi.setSystemTime(new Date(2026, 11, 31, 9, 30));
    expect(await upcoming('no-dates-user')).toContain('1/1 in 1');
  });
});
