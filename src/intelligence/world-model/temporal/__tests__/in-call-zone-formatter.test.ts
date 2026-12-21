/**
 * The world-fact lines date each fact from the shared per-zone formatter (wallTimeIn) and fixed
 * en-US month and weekday names, instead of building up to three Intl.DateTimeFormat objects per
 * fact on every turn. These rows hold the lines to what the old toLocaleDateString calls wrote,
 * across zones, years and DST changes, and that dating facts builds no formatter once the zone has
 * been seen.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => null }));

import { worldFactLines } from '../in-call.js';
import type { TemporalFact } from '../types.js';

const ZONES = [
  'America/Denver',
  'America/New_York',
  'Asia/Kolkata',
  'Australia/Lord_Howe',
  'Pacific/Chatham',
  'Pacific/Kiritimati',
  'Pacific/Pago_Pago',
  undefined,
  '',
  'Not/AZone',
];
const DAY = 86_400_000;
const START = Date.UTC(2027, 11, 1);
// 7 h 41 min steps over 13 months: the new year, every hour of the day, and each DST change
const nows = Array.from({ length: 1240 }, (_, i) => START + i * 461 * 60_000);

/** The old code's zone, day key, "Oct 9[, 2027]" and "Thu Oct 15", from toLocale* per call. */
function oldZone(timeZone: string | undefined): string {
  if (!timeZone) return 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone });
    return timeZone;
  } catch {
    return 'UTC';
  }
}
const oldDayOf = (t: number, tz: string): string =>
  new Date(t).toLocaleDateString('en-CA', { timeZone: tz });
function oldShortDate(iso: string, now: number, tz: string): string {
  const t = Date.parse(iso);
  const year = (x: number): string =>
    new Date(x).toLocaleString('en-US', { year: 'numeric', timeZone: tz });
  return new Date(t).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(year(t) === year(now) ? {} : { year: 'numeric' }),
    timeZone: tz,
  });
}
function oldDayName(day: string): string {
  const at = new Date(`${day}T12:00:00Z`);
  const part = (o: Intl.DateTimeFormatOptions): string =>
    at.toLocaleDateString('en-US', { ...o, timeZone: 'UTC' });
  return `${part({ weekday: 'short' })} ${part({ month: 'short', day: 'numeric' })}`;
}

function fact(id: string, extra: Partial<TemporalFact>): TemporalFact {
  return {
    id,
    subject: 'self',
    subjectKind: 'self',
    subjectKey: 'self',
    attribute: 'event',
    value: 'dentist',
    observedAt: '2027-11-20T03:00:00.000Z',
    confidence: 0.9,
    source: { kind: 'summary', sessionId: 's' },
    validFrom: '2027-11-20T03:00:00.000Z',
    validTo: null,
    ...extra,
  } as TemporalFact;
}

/** One event `ahead` days from the caller's today, said `saidAgo` days before now. */
function eventFact(now: number, tz: string, ahead: number, saidAgo: number): TemporalFact {
  const today = oldDayOf(now, tz);
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + ahead);
  const eventDate = d.toISOString().slice(0, 10);
  return fact(`e${ahead}`, { eventDate, observedAt: new Date(now - saidAgo * DAY).toISOString() });
}

/** The line the old helpers give for that event. */
function oldEventLine(f: TemporalFact, now: number, tz: string, ahead: number): string {
  const relative = ahead === 0 ? 'today, ' : ahead === 1 ? 'tomorrow, ' : '';
  const when =
    ahead >= 0
      ? `, ${relative}${oldDayName(f.eventDate!)}`
      : `, was ${oldDayName(f.eventDate!)} (no word yet on how it went)`;
  return `(you said on ${oldShortDate(f.observedAt, now, tz)}) Sam event: dentist${when}`;
}

describe('world-fact dates from the shared per-zone formatter', () => {
  it('dates every line as the old toLocaleDateString calls did, in every zone across a year', () => {
    let checked = 0;
    // Zones interleaved per instant, so a formatter answering for the wrong zone would fail
    for (const [i, now] of nows.entries()) {
      for (const timeZone of ZONES) {
        const tz = oldZone(timeZone);
        const ahead = (i % 15) - 6; // from 6 days past to 8 ahead
        const saidAgo = [0, 3, 40, 200, 400][i % 5]; // last year's facts carry their year
        const f = eventFact(now, tz, ahead, saidAgo);
        const lines = worldFactLines([f], { now, timeZone, userName: 'Sam' });
        expect(lines, `${String(timeZone)} ${new Date(now).toISOString()}`).toEqual([
          oldEventLine(f, now, tz, ahead),
        ]);
        checked++;
      }
    }
    expect(checked).toBe(nows.length * ZONES.length);
  });

  it('keeps "since" days and a bad stored date reading as before', () => {
    const now = Date.parse('2028-01-01T04:30:00Z'); // still Dec 31 2027 in New York
    const since = fact('j1', { attribute: 'job', value: 'works at Beta', since: '2027-12-27' });
    expect(worldFactLines([since], { now, timeZone: 'America/New_York', userName: 'Sam' })).toEqual(
      [`(you said on Nov 19) Sam job: works at Beta, since ${oldDayName('2027-12-27')}`]
    );
    // Kiritimati is already in 2028, so the Nov 20 2027 fact carries its year
    expect(
      worldFactLines([since], { now, timeZone: 'Pacific/Kiritimati', userName: 'Sam' })
    ).toEqual([`(you said on Nov 20, 2027) Sam job: works at Beta, since Mon Dec 27`]);
    const bad = fact('j2', { attribute: 'job', value: 'works at Beta', since: 'someday' });
    expect(worldFactLines([bad], { now, timeZone: 'America/New_York', userName: 'Sam' })).toEqual([
      `(you said on Nov 19) Sam job: works at Beta, since ${oldDayName('someday')}`,
    ]);
    expect(oldDayName('someday')).toBe('Invalid Date Invalid Date');
  });

  it('builds no Intl.DateTimeFormat to date facts once the zone has been seen', () => {
    const known = ['America/Denver', 'Asia/Kolkata', 'Pacific/Chatham', undefined];
    const facts = (now: number, tz: string): TemporalFact[] =>
      [-3, 0, 1, 5].map((ahead, k) => eventFact(now, tz, ahead, [0, 40, 400, 3][k]));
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
    const sets = nows
      .slice(0, 50)
      .flatMap((now) =>
        known.map((timeZone) => ({ now, timeZone, facts: facts(now, oldZone(timeZone)) }))
      );
    try {
      Intl.DateTimeFormat = counting;
      // First sight of each zone may build one
      for (const s of sets.slice(0, known.length)) worldFactLines(s.facts, s);
      // Positive control: a formatter built here is counted
      new Intl.DateTimeFormat('en-US', { timeZone: 'UTC' });
      expect(built).toBeGreaterThan(0);
      built = 0;
      for (const s of sets) expect(worldFactLines(s.facts, s)).toHaveLength(4);
    } finally {
      Intl.DateTimeFormat = Real;
    }
    expect(built).toBe(0);
  });
});
