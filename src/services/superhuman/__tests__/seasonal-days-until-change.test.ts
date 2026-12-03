/**
 * getDaysUntilSeasonChange counts to the day getCurrentSeason reports the next season, on every
 * day of the year. Seasons are by month (winter from December 1). The count used to run to the
 * equinox or solstice, so early in each season it ran past the season's own end: 107 days of
 * winter left on December 3. Every date here is pinned and local, like the code; no row reads
 * the real clock.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../firestore-utils.js', () => ({
  getFirestoreDb: vi.fn(() => null),
  cleanForFirestore: vi.fn((obj) => obj),
  recordDegradation: vi.fn(),
}));

import { getCurrentSeason, getDaysUntilSeasonChange } from '../seasonal-awareness.js';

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
