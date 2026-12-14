/**
 * Oracle rows for the day counts the model is told about the last call (#4648): the greeting's
 * "last time you talked" (callerHistory) and the system prompt's last-call line
 * (lastCallAwareness), swept over every day of a leap year in six zones and gaps from hours to
 * weeks, against calendar days counted by oracle-clock.ts. Plus one row per builder proving a
 * missing or impossible last call is left out. scripts/context-facts/__tests__/inventory.test.ts
 * requires both describe blocks per builder.
 */
import { beforeAll, describe, expect, it } from 'vitest';

import { callerHistory, greetingFacts } from '../greeting-direction.js';
import { lastCallAwareness } from '../welcome-back.js';
import {
  calendarDaysIn,
  expectRealOffsets,
  sweep,
  ZONES,
} from '../../shared/__tests__/oracle-clock.js';

const YEAR = 2028;
const HOUR = 3_600_000;
/** Gaps from the last call to now: same day or not, across midnight, and weeks back. */
const GAPS = [3, 20, 30, 77, 12 * 24 + 5, 45 * 24];
const TIMES: Array<[number, number]> = [
  [0, 30],
  [9, 0],
  [23, 30],
];
/** A calendar-day word: right only in the caller's own zone. */
const DAY_WORD = /today|yesterday|\b\d+ days ago/;

/** "last time you talked", as the greeting's facts promise it. */
function inWords(days: number): string {
  if (days === 0) return 'earlier today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 30) return `about ${Math.round(days / 7)} weeks ago`;
  return 'a while ago';
}

/** The system prompt's last-call line, as welcome-back.ts promises it (no time labels). */
function promptLine(days: number): string {
  if (days === 0) return 'You talked earlier today.';
  if (days === 1) return 'You talked yesterday.';
  if (days < 7) return `Last talked ${days} days ago.`;
  if (days < 30) return `It's been about ${Math.round(days / 7)} weeks since you last talked.`;
  const months = Math.round(days / 30);
  return `It's been a while - about ${months} month${days > 45 ? 's' : ''} since you last talked.`;
}

beforeAll(() => expectRealOffsets());

describe('oracle: callerHistory', () => {
  it('counts calendar days where the caller lives, every day of a year in six zones', () => {
    let crossed = 0;
    for (const { zone, at: now } of sweep(YEAR, ZONES, TIMES)) {
      for (const gap of GAPS) {
        const last = new Date(now.getTime() - gap * HOUR);
        const days = calendarDaysIn(zone, last, now);
        if (gap < 24 && days === 1) crossed++;
        const history = callerHistory({ totalConversations: 3, lastContact: last }, now, zone);
        expect(history?.daysSince, `${zone} ${now.toISOString()} -${gap}h`).toBe(days);
        expect(greetingFacts('', undefined, history)['last time you talked']).toBe(inWords(days));
      }
    }
    expect(crossed).toBeGreaterThan(1000); // under a day ago but yesterday: the case 24-hour counting gets wrong
  });
});

describe('unknown omitted: callerHistory', () => {
  const now = new Date('2028-03-12T15:00:00Z');
  it.each([
    ['no last call', undefined],
    ['an unreadable date', 'not a date'],
    ['a date after now', new Date(now.getTime() + 2 * HOUR)],
  ])('%s: no "last time you talked"', (_case, lastContact) => {
    const history = callerHistory({ totalConversations: 3, lastContact }, now, 'America/New_York');
    const facts = greetingFacts('', undefined, history);
    expect(facts).not.toHaveProperty('last time you talked');
    expect(facts['how well you know each other']).toBe('3 calls so far'); // positive control
  });

  // #4648: with no zone the count is made in UTC and stated as the caller's own day. A call at
  // 6 pm Eastern and one at 8 pm the next evening read as "2 days ago". Pinned, not fixed here.
  it.skip('#4648 no zone: no calendar-day word counted in UTC', () => {
    const last = new Date('2028-03-06T23:00:00Z'); // Mon 6 pm Eastern
    const later = new Date('2028-03-08T01:00:00Z'); // Tue 8 pm Eastern (Wed in UTC)
    const facts = greetingFacts(
      '',
      undefined,
      callerHistory({ totalConversations: 3, lastContact: last }, later)
    );
    expect(facts['last time you talked'] ?? '').not.toMatch(DAY_WORD);
  });
});

describe('oracle: lastCallAwareness', () => {
  it.each([['off'], ['on']])(
    'MEMORY_TIME_LABELS=%s: the last-call line counts calendar days where the caller lives',
    (labels) => {
      const env = { MEMORY_TIME_LABELS: labels, RECENT_CALL_RESTRAINT: 'off' };
      for (const { zone, at: now } of sweep(YEAR, ZONES, TIMES)) {
        for (const gap of GAPS) {
          const last = new Date(now.getTime() - gap * HOUR);
          const [line] = lastCallAwareness({ at: last, now, zone }, undefined, env);
          expect(line, `${zone} ${now.toISOString()} -${gap}h`).toBe(
            promptLine(calendarDaysIn(zone, last, now))
          );
        }
      }
    }
  );
});

describe('unknown omitted: lastCallAwareness', () => {
  const now = new Date('2028-03-12T15:00:00Z');
  it.each([undefined, 'Not/AZone'])(
    'zone %s, labels on, under a day: hours, never a day word',
    (zone) => {
      for (const gap of [2, 9, 20]) {
        const [line] = lastCallAwareness({ at: now.getTime() - gap * HOUR, now, zone }, undefined, {
          MEMORY_TIME_LABELS: 'on',
        });
        expect(line).toMatch(/^Your last call was about \d+ hours ago\.$/);
        expect(line).not.toMatch(DAY_WORD);
      }
    }
  );

  // #4648: past a day, or with time labels off, a missing zone still yields a UTC day count
  // stated as the caller's ("Last talked 2 days ago" for one evening apart). Pinned, not fixed here.
  it.skip('#4648 no zone: no calendar-day word counted in UTC', () => {
    const last = new Date('2028-03-06T23:00:00Z');
    const later = new Date('2028-03-08T01:00:00Z');
    for (const labels of ['on', 'off']) {
      const [line] = lastCallAwareness({ at: last, now: later }, undefined, {
        MEMORY_TIME_LABELS: labels,
      });
      expect(line).not.toMatch(DAY_WORD);
    }
  });
});
