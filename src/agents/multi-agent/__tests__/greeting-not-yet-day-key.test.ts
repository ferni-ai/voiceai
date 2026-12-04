/**
 * The hello's "not yet" checks read the caller's day from localDayKey (the shared per-zone
 * formatter) instead of building an en-CA Intl.DateTimeFormat on every call. These rows hold the
 * new answers to what that per-call formatter said, the decisions built on them at zone edges, and
 * that a hello builds no formatter once its zone has been seen.
 */
import { describe, expect, it } from 'vitest';

import { localDayKey } from '../../../utils/calendar-days.js';
import { isValidTimeZone } from '../../../utils/time-zone.js';
import { commitmentAhead, namesDayAhead, openingRestraint } from '../greeting-not-yet.js';

const ZONES = [
  'Pacific/Kiritimati',
  'Pacific/Pago_Pago',
  'Asia/Tokyo',
  'America/Los_Angeles',
  'Pacific/Chatham',
  'Asia/Kolkata',
  undefined,
  '',
  'Not/AZone',
];

/**
 * What greeting-not-yet's localYmd said before: an en-CA formatter built per call, UTC for no or an
 * unknown zone. Kept here per zone only so these rows don't spend the time this change saves.
 */
const oldFormats = new Map<string, Intl.DateTimeFormat>();
function oldYmd(at: number, timeZone?: string): string {
  const zone = isValidTimeZone(timeZone) ? timeZone : 'UTC';
  let f = oldFormats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    oldFormats.set(zone, f);
  }
  return f.format(new Date(at));
}
const addDays = (ymd: string, days: number): string =>
  new Date(Date.parse(`${ymd}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

const HOUR = 3_600_000;
const START = Date.UTC(2028, 2, 1);
const instants = Array.from({ length: Math.ceil((61 * 24) / 7) }, (_, i) => START + i * 7 * HOUR);
const STATEMENTS = [
  'interview monday',
  'my show tonight',
  'the dentist tomorrow',
  'a trip next week',
  'the party this weekend',
  'my review on 2028-03-17',
  'last friday was rough',
];
const NO_FLAGS: Record<string, string | undefined> = {};

describe('the hello reads the caller day from the shared per-zone formatter', () => {
  it('names the day the old per-call formatter named, unknown and empty zones in UTC', () => {
    let checked = 0;
    for (const at of instants) {
      for (const zone of ZONES) {
        expect(localDayKey(at, zone), `${String(zone)} ${new Date(at).toISOString()}`).toBe(
          oldYmd(at, zone)
        );
        checked++;
      }
    }
    expect(checked).toBe(instants.length * ZONES.length);
  });

  it('keeps every not-yet decision the old day keys gave, at the zone edges', () => {
    let ahead = 0;
    let checked = 0;
    for (const now of instants) {
      for (const zone of ZONES) {
        const today = oldYmd(now, zone);
        for (const statement of STATEMENTS) {
          for (const gapHours of [5, 30, 77]) {
            const createdAt = now - gapHours * HOUR;
            const want = namesDayAhead(statement, today, oldYmd(createdAt, zone));
            const where = `${String(zone)} ${new Date(now).toISOString()} -${gapHours}h ${statement}`;
            expect(commitmentAhead({ statement, createdAt }, now, zone, NO_FLAGS), where).toBe(
              want
            );
            if (want) ahead++;
            checked++;
          }
          const daysSince = 2;
          const keep = !namesDayAhead(statement, today, addDays(today, -daysSince));
          const r = openingRestraint(
            { calls: 3, daysSince, lastTopic: statement },
            zone,
            now,
            NO_FLAGS
          );
          expect(r.history?.lastTopic, `${String(zone)} ${new Date(now).toISOString()}`).toBe(
            keep ? statement : undefined
          );
        }
      }
    }
    // Both answers occur, so a check that always said one of them would fail here
    expect(ahead).toBeGreaterThan(0);
    expect(ahead).toBeLessThan(checked);
  });

  it('builds no Intl.DateTimeFormat for a hello once its zone has been seen', () => {
    // A zone the runtime doesn't know is left out: every check of one still tries to build a
    // formatter (isValidTimeZone caches only good zones), before this change and after it
    const seen = ZONES.filter((zone) => zone !== 'Not/AZone');
    const Real = Intl.DateTimeFormat;
    let built = 0;
    const counting = new Proxy(Real, {
      construct(target, args) {
        built++;
        return Reflect.construct(target, args) as object;
      },
      apply(target, self, args) {
        built++;
        return Reflect.apply(target, self, args) as unknown;
      },
    });
    const now = Date.UTC(2028, 4, 10, 9);
    const hello = (zone?: string): void => {
      openingRestraint(
        { calls: 3, daysSince: 1, lastTopic: 'the dentist tomorrow' },
        zone,
        now,
        NO_FLAGS
      );
      commitmentAhead(
        { statement: 'interview monday', createdAt: now - 30 * HOUR },
        now,
        zone,
        NO_FLAGS
      );
    };
    try {
      Intl.DateTimeFormat = counting;
      for (const zone of ZONES) hello(zone); // first sight of each zone may build one
      // Positive control: a formatter built here is counted
      new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' });
      expect(built).toBeGreaterThan(0);
      built = 0;
      for (let i = 0; i < 50; i++) for (const zone of seen) hello(zone);
    } finally {
      Intl.DateTimeFormat = Real;
    }
    expect(built).toBe(0);
  });
});

// localDayKey gives '' for a non-finite now (the offline eval passes Date.parse of a malformed
// row). Every day compares as ahead of '', so without a guard every dated line read as "ahead";
// the old localYmd threw instead.
describe('no today (a non-finite now)', () => {
  const said = START - 30 * HOUR;

  it.each([
    ['an ISO-dated statement', { statement: 'my review on 2028-03-17', createdAt: said }],
    ['a weekday statement', { statement: 'interview monday', createdAt: said }],
    [
      'a stored target date',
      { statement: 'the review', createdAt: said, targetDate: START + 86_400_000 },
    ],
  ])('commitmentAhead: %s is not ahead', (_name, c) => {
    expect(localDayKey(Number.NaN)).toBe('');
    // Positive control: the same commitment with a real now is ahead.
    expect(commitmentAhead(c, START, 'America/Los_Angeles', NO_FLAGS)).toBe(true);
    expect(commitmentAhead(c, Number.NaN, 'America/Los_Angeles', NO_FLAGS)).toBe(false);
  });

  it.each([2, undefined])('openingRestraint keeps a dated topic (daysSince %s)', (daysSince) => {
    const topic = 'my review on 2028-03-17';
    // Positive control: with a real now the topic names a day ahead and is dropped.
    const real = openingRestraint(
      { calls: 3, daysSince, lastTopic: topic },
      'Asia/Tokyo',
      START,
      NO_FLAGS
    );
    expect(real.history?.lastTopic).toBeUndefined();
    const r = openingRestraint(
      { calls: 3, daysSince, lastTopic: topic },
      'Asia/Tokyo',
      Number.NaN,
      NO_FLAGS
    );
    expect(r.history?.lastTopic).toBe(topic);
    expect(r.allows(topic)).toBe(true);
  });
});
