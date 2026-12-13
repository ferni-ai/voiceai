/**
 * #4731: a remembered date before 1 AD is said with its era ("Jan 25, 501 BC"), where main said
 * "Jan 25, -500" (wallTimeIn counts those years astronomically: 1 BC is year 0). Dates from 1 AD on
 * are said exactly as main said them, checked against main's shortDate copied below, in every zone.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => null }));

import { worldFactLines } from '../in-call.js';
import type { TemporalFact } from '../types.js';
import { wallTimeIn } from '../../../../utils/time-zone.js';

function factSaidAt(observedAt: string): TemporalFact {
  const made: TemporalFact = {
    id: 'j1',
    subject: 'self',
    subjectKind: 'self',
    subjectKey: 'self',
    attribute: 'job',
    value: 'works at Beta',
    observedAt,
    confidence: 0.9,
    source: { kind: 'summary', sessionId: 's' },
    validFrom: '2027-11-20T03:00:00.000Z',
    validTo: null,
  };
  return made;
}

/** The date a line says, read off "(you said on <date>) ...". */
function said(observedAt: string, now: number, timeZone?: string): string {
  const [line] = worldFactLines([factSaidAt(observedAt)], { now, timeZone, userName: 'Sam' });
  return line?.match(/^\(you said on (.+?)\) /)?.[1] ?? `no date in: ${line}`;
}

// main's shortDate (9a208c92), verbatim apart from its name: the reference for years from 1 AD on.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function mainShortDate(iso: string, now: number, tz: string): string | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const said = wallTimeIn(new Date(t), tz);
  const thisYear = Number.isFinite(now) ? wallTimeIn(new Date(now), tz).year : Number.NaN;
  const monthDay = `${MONTHS[said.month - 1]} ${said.day}`;
  return said.year === thisYear ? monthDay : `${monthDay}, ${said.year}`;
}

/** The date as en-US writes it with its era, built from Intl alone: the spec for every year. */
function withEra(iso: string, now: number, tz: string): string {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    era: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  const parts = (t: number) =>
    Object.fromEntries(f.formatToParts(new Date(t)).map((p) => [p.type, p.value]));
  const d = parts(Date.parse(iso));
  const n = Number.isFinite(now) ? parts(now) : null;
  const monthDay = `${d.month} ${d.day}`;
  if (n && n.year === d.year && n.era === d.era) return monthDay;
  return d.era === 'BC' ? `${monthDay}, ${d.year} BC` : `${monthDay}, ${d.year}`;
}

const ZONES = [
  'UTC',
  'America/New_York',
  'Europe/London',
  'Europe/Dublin',
  'Australia/Lord_Howe',
  'Pacific/Chatham',
  'America/St_Johns',
  'Asia/Kolkata',
  'Pacific/Kiritimati',
  'America/Phoenix',
];
const AD = [
  '0001-01-01T00:00:00.000Z', // still Dec 31, 1 BC west of UTC
  '0001-01-01T12:00:00.000Z',
  '0050-07-04T12:00:00.000Z',
  '0099-12-31T23:30:00.000Z',
  '0100-01-01T00:30:00.000Z',
  '1582-10-15T12:00:00.000Z',
  '1900-01-01T00:00:00.000Z',
  '1970-01-01T00:00:00.000Z',
  '2026-10-09T12:00:00.000Z',
  '2027-01-01T00:30:00.000Z',
  '2027-10-09T12:00:00.000Z',
  '2027-12-31T23:30:00.000Z',
  '2028-02-29T12:00:00.000Z',
  new Date(8.64e15).toISOString(),
];
const BC = [
  '0000-12-31T23:30:00.000Z', // already Jan 1, 1 AD east of UTC
  '0000-06-01T12:00:00.000Z',
  '-000001-03-01T12:00:00.000Z',
  '-000500-01-25T12:00:00.000Z',
  '-009999-12-31T12:00:00.000Z',
  new Date(-8.64e15).toISOString(),
];
const NOWS = [
  Date.parse('2027-06-15T12:00:00Z'),
  Date.parse('2027-12-31T23:30:00Z'),
  Date.parse('2028-01-01T00:30:00Z'),
  Number.NaN,
];

describe('a remembered date before 1 AD is said with its era', () => {
  it('year -500 is 501 BC, year 0 is 1 BC, and the far end of the range is BC (UTC)', () => {
    const now = Date.parse('2027-12-15T12:00:00Z');
    expect(said('-000500-01-25T12:00:00.000Z', now)).toBe('Jan 25, 501 BC');
    expect(said('0000-06-01T12:00:00.000Z', now)).toBe('Jun 1, 1 BC');
    expect(said('-000001-03-01T12:00:00.000Z', now)).toBe('Mar 1, 2 BC');
    expect(said(new Date(-8.64e15).toISOString(), now)).toBe('Apr 20, 271822 BC');
  });

  it.each(ZONES)('in %s, every date is said as en-US writes it with its era', (tz) => {
    let bcSaid = 0;
    for (const at of [...AD, ...BC]) {
      for (const now of NOWS) {
        const spoken = said(at, now, tz);
        expect(spoken, `${at} now=${now}`).toBe(withEra(at, now, tz));
        if (spoken.endsWith(' BC')) bcSaid += 1;
      }
    }
    expect(bcSaid).toBeGreaterThan(0);
  });

  it('a BC date in the same BC year as now drops its year, as any same-year date does', () => {
    const now = Date.parse('-000500-06-15T12:00:00Z');
    expect(said('-000500-01-25T12:00:00.000Z', now)).toBe('Jan 25');
    expect(said('-000499-01-25T12:00:00.000Z', now)).toBe('Jan 25, 500 BC');
  });

  // 1 BC and 1 AD are both "year 1" once the era is dropped: only the era tells them apart
  it('a date in 1 BC keeps its year and era when now is in 1 AD', () => {
    expect(said('0000-12-30T12:00:00.000Z', Date.parse('0001-06-15T12:00:00Z'))).toBe(
      'Dec 30, 1 BC'
    );
  });

  it('a date in 1 AD keeps its year when now is in 1 BC', () => {
    expect(said('0001-01-02T12:00:00.000Z', Date.parse('0000-06-15T12:00:00Z'))).toBe('Jan 2, 1');
  });

  const ACROSS = [
    '0000-06-01T12:00:00.000Z',
    '0000-12-30T12:00:00.000Z',
    '0000-12-31T23:30:00.000Z',
    '0001-01-01T00:30:00.000Z',
    '0001-01-02T12:00:00.000Z',
    '0001-07-04T12:00:00.000Z',
  ];
  const NEAR_NOWS = [Date.parse('0000-06-15T12:00:00Z'), Date.parse('0001-06-15T12:00:00Z')];

  it.each(ZONES)('in %s, a date across the 1 BC / 1 AD line keeps its year and era', (tz) => {
    let sameYear = 0;
    let withYear = 0;
    for (const at of ACROSS) {
      for (const now of NEAR_NOWS) {
        const spoken = said(at, now, tz);
        expect(spoken, `${at} now=${now}`).toBe(withEra(at, now, tz));
        if (spoken.includes(',')) withYear += 1;
        else sameYear += 1;
      }
    }
    expect(sameYear).toBeGreaterThan(0);
    expect(withYear).toBeGreaterThan(0);
  });
});

describe('dates from 1 AD on are said exactly as main said them', () => {
  it.each(ZONES)('in %s', (tz) => {
    let checked = 0;
    for (const at of AD) {
      if (wallTimeIn(new Date(at), tz).year < 1) continue; // a BC day in this zone
      for (const now of NOWS) {
        expect(said(at, now, tz), `${at} now=${now}`).toBe(mainShortDate(at, now, tz));
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('with no zone it is UTC, as on main', () => {
    for (const at of AD) {
      for (const now of NOWS) expect(said(at, now)).toBe(mainShortDate(at, now, 'UTC'));
    }
  });
});
