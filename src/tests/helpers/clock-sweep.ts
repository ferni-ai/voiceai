/**
 * Runs date and time code under a fake clock across every day of two years, in five zones, near
 * midnight, and reports where its answer depends on the zone the server runs in.
 *
 * Code that reads the clock and answers in calendar terms (a day count, a date, a season, a
 * weekday, a time-of-day bucket) should give the same answer at the same local wall-clock time
 * wherever the server runs. Counting milliseconds to a local midnight, or mixing UTC and local
 * date parts, breaks that only near midnight and only in some zones, so a test that reads the
 * real clock stays green most of the year. This checks every day of 2027 and 2028 (a leap year)
 * at 00:30 and 23:30 local, in UTC and four zones with DST changes at different dates or of half
 * an hour, against what the same code says in UTC.
 *
 * Two oracles:
 *   - 'wall' (the default): the answer at a local wall-clock time equals UTC's at that time.
 *   - 'instant': for code pinned to one zone on purpose (a UTC day key, US market hours), the
 *     answer at an instant equals UTC's at that instant.
 *
 * Each zone's real UTC offset in January and July is asserted before its run, so a sweep can't
 * pass by running in the host's zone. Math.random returns 0.5 during a sweep.
 */
import { expect, vi } from 'vitest';

/** Each zone with its UTC offset (getTimezoneOffset minutes) in January and July, 2027 and 2028. */
export const SWEEP_ZONES: ReadonlyArray<readonly [zone: string, january: number, july: number]> = [
  ['UTC', 0, 0],
  ['America/New_York', 300, 240],
  ['America/Los_Angeles', 480, 420],
  ['Europe/London', 0, -60],
  ['Australia/Lord_Howe', -660, -630],
];
/** 2028 is a leap year. */
export const SWEEP_YEARS = [2027, 2028] as const;
/** Local hour and minute: half an hour after and before midnight. */
export const SWEEP_TIMES: ReadonlyArray<readonly [hour: number, minute: number]> = [
  [0, 30],
  [23, 30],
];

export type ClockOracle = 'wall' | 'instant';

/** The sweep's points as local wall-clock parts: [year, month (0-based), day, hour, minute]. */
function wallPoints(): Array<[number, number, number, number, number]> {
  const points: Array<[number, number, number, number, number]> = [];
  for (const year of SWEEP_YEARS) {
    for (let month = 0; month < 12; month += 1) {
      const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      for (let day = 1; day <= days; day += 1) {
        for (const [hour, minute] of SWEEP_TIMES) points.push([year, month, day, hour, minute]);
      }
    }
  }
  return points;
}

/** The answer as text; a Date as local wall-clock time ('wall') or as its instant ('instant'). */
function render(value: unknown, oracle: ClockOracle): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const wall = (d: Date) =>
    `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  return JSON.stringify(value, function (this: Record<string, unknown>, key: string, out: unknown) {
    const raw = this[key];
    if (!(raw instanceof Date)) return out;
    return oracle === 'wall' ? wall(raw) : raw.toISOString();
  });
}

function setZone(zone: string, january: number, july: number): void {
  process.env.TZ = zone;
  for (const year of SWEEP_YEARS) {
    expect([
      new Date(year, 0, 1).getTimezoneOffset(),
      new Date(year, 6, 1).getTimezoneOffset(),
    ]).toEqual([january, july]);
  }
}

/**
 * Every point where `read` (which reads the clock) answers differently in a zone than in UTC, as
 * "<zone> <time>: <answer>, UTC: <answer>". Empty when the code doesn't depend on the host's zone.
 */
export async function sweepClock(
  read: () => unknown,
  oracle: ClockOracle = 'wall'
): Promise<string[]> {
  const hostZone = process.env.TZ;
  const misses: string[] = [];
  vi.useFakeTimers({ toFake: ['Date'] });
  const random = vi.spyOn(Math, 'random').mockReturnValue(0.5);
  try {
    let instants: number[] = [];
    let reference: string[] = [];
    for (const [zone, january, july] of SWEEP_ZONES) {
      setZone(zone, january, july);
      // The points are wall-clock times in this zone, or UTC's instants for 'instant'.
      if (zone === 'UTC' || oracle === 'wall') {
        instants = wallPoints().map(([y, mo, d, h, mi]) => new Date(y, mo, d, h, mi).getTime());
      }
      const answers: string[] = [];
      for (const at of instants) {
        vi.setSystemTime(at);
        answers.push(render(await read(), oracle));
      }
      if (zone === 'UTC') reference = answers;
      answers.forEach((answer, i) => {
        if (answer !== reference[i]) {
          const at = new Date(instants[i]).toString().slice(0, 24);
          misses.push(`${zone} ${at}: ${answer.slice(0, 120)}, UTC: ${reference[i].slice(0, 120)}`);
        }
      });
    }
  } finally {
    random.mockRestore();
    vi.useRealTimers();
    if (hostZone === undefined) delete process.env.TZ;
    else process.env.TZ = hostZone;
  }
  return misses;
}
