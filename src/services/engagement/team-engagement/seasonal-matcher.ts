/** Calendar schedule matcher for seasonal team engagement events. */

import { SEASONAL_EVENTS } from './seasonal-events.js';
import type { SeasonalEvent } from './types.js';

interface SeasonalScheduleRule {
  readonly id: string;
  readonly matches: (month: number, day: number, dow: number) => boolean;
  readonly bounds: (year: number, today: Date) => readonly [Date, Date];
}

const SEASONAL_SCHEDULE_RULES: readonly SeasonalScheduleRule[] = [
  {
    id: 'new_year',
    matches: (m, d) => m === 0 && d === 1,
    bounds: (y) => [new Date(y, 0, 1), new Date(y, 0, 1)],
  },
  {
    id: 'chinese_new_year',
    matches: (m, d) => m === 0 && d >= 20 && d <= 31,
    bounds: (y) => [new Date(y, 0, 20), new Date(y, 0, 31)],
  },
  {
    id: 'international_womens_day',
    matches: (m, d) => m === 2 && d === 8,
    bounds: (y) => [new Date(y, 2, 8), new Date(y, 2, 8)],
  },
  {
    id: 'spring',
    matches: (m, d) => m === 2 && d === 20,
    bounds: (y) => [new Date(y, 2, 20), new Date(y, 2, 20)],
  },
  {
    id: 'mothers_day',
    matches: (m, d, dow) => m === 4 && d >= 8 && d <= 14 && dow === 0,
    bounds: (_y, today) => [today, today],
  },
  {
    id: 'fathers_day',
    matches: (m, d, dow) => m === 5 && d >= 15 && d <= 21 && dow === 0,
    bounds: (_y, today) => [today, today],
  },
  {
    id: 'summer_solstice',
    matches: (m, d) => m === 5 && d === 21,
    bounds: (y) => [new Date(y, 5, 21), new Date(y, 5, 21)],
  },
  {
    id: 'mental_health_day',
    matches: (m, d) => m === 9 && d === 10,
    bounds: (y) => [new Date(y, 9, 10), new Date(y, 9, 10)],
  },
  {
    id: 'thanksgiving',
    matches: (m, d, dow) => m === 10 && d >= 22 && d <= 28 && dow === 4,
    bounds: (_y, today) => [today, today],
  },
  {
    id: 'winter_solstice',
    matches: (m, d) => m === 11 && d === 21,
    bounds: (y) => [new Date(y, 11, 21), new Date(y, 11, 21)],
  },
];

function buildEvent(id: string, startDate: Date, endDate: Date): SeasonalEvent | null {
  const template = SEASONAL_EVENTS[id];
  if (template === undefined) return null;
  return { id, ...template, startDate, endDate, userCelebrated: false };
}

export function resolveActiveSeasonalEvent(today: Date = new Date()): SeasonalEvent | null {
  const year = today.getFullYear();
  const month = today.getMonth();
  const day = today.getDate();
  const dow = today.getDay();

  const rule = SEASONAL_SCHEDULE_RULES.find((r) => r.matches(month, day, dow));
  if (rule === undefined) return null;
  const [startDate, endDate] = rule.bounds(year, today);
  return buildEvent(rule.id, startDate, endDate);
}
