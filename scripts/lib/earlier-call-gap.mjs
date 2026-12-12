// How long before a call an earlier call happened, in words a judge can check
// dates against.
//
// #4558: the nightly judge is told every earlier call was "days before", but the
// nightly plays a seed call minutes before the call it seeds. When Ferni gets the
// timing right ("your first class is tomorrow", said minutes earlier), the judge
// reads it as invented history. This builds the true gap from the two runs'
// wall-clock starts (wallT0, ms since the epoch), counted in the caller's zone:
//
//   12 minutes earlier, the same day (Friday 2026-11-27)
//   20 minutes earlier, the day before (Friday 2026-11-27)   <- across midnight
//   3 days before (Friday 2026-03-06)
//
// Helper only (#4558 part 1): nothing calls it yet. Wiring it into the judge's
// prompt is a separate change.
//
// Self-contained so a plain-node .mjs can import it. The calendar-day count is
// the same rule as calendarDaysBetween in src/api/insights-relationship.ts:
// civil dates in the zone, so a DST day of 23 or 25 hours is still one day.

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Year, month (1-12), day and weekday name of an instant in a zone. Throws on an unknown zone. */
function civilDate(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'long',
  }).formatToParts(new Date(ms));
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    weekday: get('weekday'),
  };
}

/** "less than a minute" / "1 minute" / "12 minutes" / "1 hour" / "23 hours" */
function elapsed(ms) {
  if (ms < MINUTE_MS) return 'less than a minute';
  if (ms < HOUR_MS) {
    const n = Math.floor(ms / MINUTE_MS);
    return n === 1 ? '1 minute' : `${n} minutes`;
  }
  const n = Math.floor(ms / HOUR_MS);
  return n === 1 ? '1 hour' : `${n} hours`;
}

/**
 * The gap between an earlier call and a later one, or null when either start is
 * missing or not a finite number, the "earlier" call starts after the later one,
 * or the zone is missing or unknown.
 */
export function earlierCallGap(earlierWallT0, laterWallT0, timeZone) {
  if (!Number.isFinite(earlierWallT0) || !Number.isFinite(laterWallT0)) return null;
  if (typeof timeZone !== 'string' || !timeZone) return null;
  const gap = laterWallT0 - earlierWallT0;
  if (gap < 0) return null;
  let then;
  let now;
  try {
    then = civilDate(earlierWallT0, timeZone);
    now = civilDate(laterWallT0, timeZone);
  } catch {
    return null; // unknown zone, or an instant outside the Date range
  }
  const days = Math.round(
    (Date.UTC(now.year, now.month - 1, now.day) - Date.UTC(then.year, then.month - 1, then.day)) /
      DAY_MS
  );
  const pad = (n) => String(n).padStart(2, '0');
  const when = `(${then.weekday} ${then.year}-${pad(then.month)}-${pad(then.day)})`;
  if (days === 0) return `${elapsed(gap)} earlier, the same day ${when}`;
  if (days === 1) return `${elapsed(gap)} earlier, the day before ${when}`;
  return `${days} days before ${when}`;
}
