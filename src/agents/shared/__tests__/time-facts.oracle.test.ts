/**
 * Oracle rows for the clock facts the model is told (#4648): each builder's rendered day, date,
 * time and part of the day, swept over every day of a leap year in six zones, against
 * oracle-clock.ts (independent of the builders' code). Plus one row per builder proving an
 * unknown caller clock is left out, never filled with the server's or a default.
 * scripts/context-facts/__tests__/inventory.test.ts requires both describe blocks per builder.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { sentWhen } from '../../multi-agent/recent-texts-awareness.js';
import { packetReminder } from '../../personas/context-packet/turn-packet.js';
import { localClockContext } from '../local-clock.js';
import { timeContext } from '../time-context.js';
import { worldNowNote } from '../world-now.js';
import {
  clock12,
  expectRealOffsets,
  MONTHS,
  PART_WORDS,
  specPartOfDay,
  sweep,
  wall,
  WEEKDAYS,
  ZONES,
  type Wall,
} from './oracle-clock.js';

const YEAR = 2028; // a leap year
const CLOCK = /\b\d{1,2}:\d{2}\b/;
const UNKNOWN = [undefined, 'Not/AZone'];
const at = new Date('2028-03-12T07:30:00Z'); // a DST-change morning in the US
/**
 * Each year sweep calls its builder for 21,960 instants (366 days x 10 wall times x 6 zones), so the
 * rows are heavy by design. Under coverage on a CI runner (the merge-queue run that dropped #4660)
 * they took 8.1, 17.4, 11.8, 34.0 and 2.5 s against the unit config's 20 s testTimeout; the
 * recentTextsBlock row (65,880 sentWhen calls, each building up to four Intl.DateTimeFormat) timed
 * out. The sweeps stay whole, so every year-sweep block gets its own limit.
 */
const SWEEP = { timeout: 120_000 };

/** "the middle of the night" before five (local-clock.ts' promise), else the part of the day. */
const ferniPart = (h: number) => (h < 5 ? 'the middle of the night' : specPartOfDay(h));

/** The US date the "Right now" line names, from the calendar alone. */
function usHoliday(w: Wall): string | undefined {
  const nth = (month: number, dow: number, n: number): number => {
    const days: number[] = [];
    for (let d = 1; d <= new Date(Date.UTC(w.year, month, 0)).getUTCDate(); d++) {
      if (new Date(Date.UTC(w.year, month - 1, d)).getUTCDay() === dow) days.push(d);
    }
    return n > 0 ? days[n - 1] : days[days.length - 1];
  };
  const moving: Array<[number, number, number, string]> = [
    [1, 1, 3, 'Martin Luther King Jr. Day'],
    [2, 1, 3, "Presidents' Day"],
    [5, 0, 2, "Mother's Day"],
    [5, 1, -1, 'Memorial Day'],
    [6, 0, 3, "Father's Day"],
    [9, 1, 1, 'Labor Day'],
    [11, 4, 4, 'Thanksgiving'],
  ];
  const fixed: Record<string, string> = {
    '1-1': "New Year's Day",
    '2-14': "Valentine's Day",
    '3-17': "St. Patrick's Day",
    '6-19': 'Juneteenth',
    '7-4': 'the Fourth of July',
    '10-31': 'Halloween',
    '11-11': 'Veterans Day',
    '12-24': 'Christmas Eve',
    '12-25': 'Christmas',
    '12-31': "New Year's Eve",
  };
  const hit = moving.find(([m, dow, n]) => m === w.month && nth(m, dow, n) === w.day);
  return hit?.[3] ?? fixed[`${w.month}-${w.day}`];
}

beforeAll(() => expectRealOffsets());
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('oracle: timeContext', SWEEP, () => {
  it("states the caller's own date, time and part of the day, every day of a year in six zones", () => {
    for (const { zone, at: now, local } of sweep(YEAR)) {
      const line = timeContext(now, zone);
      const date = `${WEEKDAYS[local.dow]}, ${MONTHS[local.month - 1]} ${local.day}, ${local.year}`;
      expect(line, `${zone} ${now.toISOString()}`).toContain(`For the caller it's ${date}, `);
      expect(line).toMatch(new RegExp(`${clock12(local).source}: ${specPartOfDay(local.hour)}\\.`));
    }
  });
});

describe('unknown omitted: timeContext', () => {
  it.each(UNKNOWN)('zone %s: no clock time and no part of the day stated as theirs', (zone) => {
    const line = timeContext(at, zone);
    expect(line).not.toMatch(CLOCK);
    expect(line).not.toContain('For the caller');
    expect(line).not.toMatch(/: (morning|afternoon|evening|night)\./);
    expect(line).toContain("You don't know the caller's local time");
  });
});

describe('oracle: localClockContext', SWEEP, () => {
  it("states Ferni's mountain-time day and the caller's, every day of a year in six zones", () => {
    for (const { zone, at: now, local } of sweep(YEAR)) {
      const text = localClockContext(now, zone);
      const mt = wall(now, 'America/Denver');
      const mine = `For you it's ${WEEKDAYS[mt.dow]}, ${MONTHS[mt.month - 1]} ${mt.day}, ${mt.year}, `;
      expect(text, `${zone} ${now.toISOString()}`).toContain(mine);
      expect(text).toMatch(
        new RegExp(`${clock12(mt).source} mountain time: ${ferniPart(mt.hour)}\\.`)
      );
      expect(text).toMatch(
        new RegExp(
          `For the caller it's ${WEEKDAYS[local.dow]}, ${clock12(local).source}: ${ferniPart(local.hour)}\\.`
        )
      );
    }
  });
});

describe('unknown omitted: localClockContext', () => {
  it.each(UNKNOWN)("zone %s: no caller time; Ferni's own clock stays", (zone) => {
    const text = localClockContext(at, zone);
    expect(text).not.toContain('For the caller');
    expect(text).toContain("You don't know the caller's local time");
    expect(text).toContain('mountain time'); // positive control: the known clock is still stated
  });
});

describe('oracle: worldNowNote', SWEEP, () => {
  it("states the caller's day, time, part of the day and US holiday, every day of a year in six zones", () => {
    vi.stubEnv('WORLD_NOW', 'on');
    vi.stubEnv('FERNI_LOCAL_CLOCK', 'off');
    vi.stubEnv('HOUR_ONCE', 'off');
    let holidays = 0;
    for (const { zone, at: now, local } of sweep(YEAR)) {
      const line = worldNowNote({ userData: { callerTimezone: zone } }, now);
      const day = `${WEEKDAYS[local.dow]}, ${MONTHS[local.month - 1].slice(0, 3)} ${local.day}`;
      expect(line, `${zone} ${now.toISOString()}`).toContain(`Right now for the caller: ${day}, `);
      expect(line).toMatch(
        new RegExp(`${clock12(local).source}[^,]*, ${specPartOfDay(local.hour)}\\.`)
      );
      const holiday = zone.startsWith('America/') ? usHoliday(local) : undefined;
      if (holiday) holidays++;
      if (holiday) expect(line).toContain(`Today is ${holiday}.`);
      else expect(line).not.toContain('Today is');
    }
    expect(holidays).toBeGreaterThan(2 * 17 * 9); // two US zones, 17 dates, most wall times
  });
});

describe('unknown omitted: worldNowNote', () => {
  /**
   * Both branches of unknownZoneLine: at 07:30Z it is Saturday night in Hawaii and Sunday in
   * Puerto Rico, so no day is named; at 15:00Z it is Sunday in both, so the day is named. Every
   * row runs at both.
   */
  const INSTANTS = [
    { when: '07:30Z, days differ', now: at, day: undefined },
    { when: '15:00Z, one day', now: new Date('2028-03-12T15:00:00Z'), day: 'Sunday' },
  ];
  const ANY_WEEKDAY = new RegExp(`\\b(${WEEKDAYS.join('|')})\\b`);

  it.each(UNKNOWN.flatMap((zone) => INSTANTS.map((i) => ({ zone, ...i }))))(
    'zone $zone at $when, honest actions on: no time, no part of the day',
    ({ zone, now, day }) => {
      vi.stubEnv('WORLD_NOW', 'on');
      vi.stubEnv('PROMPT_HONEST_ACTIONS', 'on');
      const line = worldNowNote({ userData: { callerTimezone: zone } }, now);
      if (day) {
        expect(line).toContain(`Right now: ${day}.`); // the branch that names the day ran
      } else {
        expect(line).not.toMatch(ANY_WEEKDAY);
      }
      expect(line).not.toMatch(CLOCK);
      expect(line).not.toMatch(PART_WORDS);
    }
  );

  it.each(UNKNOWN.flatMap((zone) => INSTANTS.map((i) => ({ zone, ...i }))))(
    'zone $zone at $when, honest actions off: a labelled UTC clock, never a part of their day',
    ({ zone, now }) => {
      vi.stubEnv('WORLD_NOW', 'on');
      vi.stubEnv('PROMPT_HONEST_ACTIONS', 'off');
      const line = worldNowNote({ userData: { callerTimezone: zone } }, now);
      expect(line).toContain("the caller's local time is unknown");
      expect(line).not.toContain('for the caller');
      expect(line).not.toMatch(PART_WORDS);
    }
  );
});

/** recentTextsBlock's time fact is sentWhen's phrase, one per text sent in the last six hours. */
describe('oracle: recentTextsBlock', SWEEP, () => {
  const part3 = (h: number) => (h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening');
  // Every label sentWhen can end with, built once instead of once per check.
  const ENDS = new Map(
    ['', ', last night', ', this morning', ', this afternoon', ', this evening'].map((label) => [
      label,
      new RegExp(`ago${label}$`),
    ])
  );
  it('labels a text sent earlier by its own local day and part of the day, every day of a year in six zones', () => {
    let lastNight = 0;
    for (const { zone, at: now, local } of sweep(YEAR)) {
      for (const hours of [0.5, 2, 5.5]) {
        const sent = new Date(now.getTime() - hours * 3_600_000);
        const then = wall(sent, zone);
        const phrase = sentWhen(sent, now, zone);
        const sameDay =
          then.year === local.year && then.month === local.month && then.day === local.day;
        const label = !sameDay
          ? ', last night'
          : part3(then.hour) === part3(local.hour)
            ? ''
            : `, this ${part3(then.hour)}`;
        if (!sameDay) lastNight++;
        expect(phrase, `${zone} ${now.toISOString()} -${hours}h`).toMatch(
          ENDS.get(label) ?? new RegExp(`ago${label}$`)
        );
      }
    }
    expect(lastNight).toBeGreaterThan(1000);
  });
});

describe('unknown omitted: recentTextsBlock', () => {
  it.each(UNKNOWN)('zone %s: how long ago only, no day or part of the day', (zone) => {
    const now = new Date('2028-03-12T15:00:00Z');
    for (const hours of [0.5, 2, 5.5, 14]) {
      const phrase = sentWhen(new Date(now.getTime() - hours * 3_600_000), now, zone);
      expect(phrase).toMatch(/ago$/);
      expect(phrase).not.toMatch(PART_WORDS);
    }
  });
});

describe('oracle: packetReminder', SWEEP, () => {
  it("states the caller's weekday and time, every day of a year in six zones", () => {
    vi.useFakeTimers();
    const times: Array<[number, number]> = [
      [0, 30],
      [11, 59],
      [23, 30],
    ];
    for (const { zone, at: now, local } of sweep(YEAR, ZONES, times)) {
      vi.setSystemTime(now);
      const text = packetReminder({ userData: { callerTimezone: zone } }, 'hi', []);
      expect(text, `${zone} ${now.toISOString()}`).toMatch(
        new RegExp(`Their time: ${WEEKDAYS[local.dow]},? ${clock12(local).source}`)
      );
    }
  });
});

describe('unknown omitted: packetReminder', () => {
  it.each(UNKNOWN)('zone %s: no "Their time" line', (zone) => {
    vi.useFakeTimers();
    vi.setSystemTime(at);
    const text = packetReminder({ userData: { callerTimezone: zone } }, 'hi', ['a turn note']);
    expect(text).not.toContain('Their time');
    expect(text).toContain('a turn note'); // positive control: the packet itself still renders
  });
});
