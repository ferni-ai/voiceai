/**
 * How the world-fact lines date a fact at the edges: a clock that isn't a number, and a host whose
 * own zone is far from UTC. A stored day ("2027-12-27") is already the caller's calendar day, so
 * its weekday must not move with the server's zone.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../../utils/firestore-utils.js', () => ({ getFirestoreDb: () => null }));

import { worldFactLines } from '../in-call.js';
import type { TemporalFact } from '../types.js';

function fact(id: string, extra: Partial<TemporalFact>): TemporalFact {
  const made: TemporalFact = {
    id,
    subject: 'self',
    subjectKind: 'self',
    subjectKey: 'self',
    attribute: 'job',
    value: 'works at Beta',
    observedAt: '2027-11-20T03:00:00.000Z',
    confidence: 0.9,
    source: { kind: 'summary', sessionId: 's' },
    validFrom: '2027-11-20T03:00:00.000Z',
    validTo: null,
    ...extra,
  };
  return made;
}

describe('world-fact dates at the edges', () => {
  it('reads a clock that is not a number as an invalid date, never throwing', () => {
    const since = fact('j1', { since: '2027-12-27' });
    for (const now of [Number.NaN, Number.POSITIVE_INFINITY]) {
      // Said at 03:00 UTC on Nov 20 (still Nov 19 in New York); with no current year, the year is written
      for (const [timeZone, said] of [
        ['America/New_York', 'Nov 19, 2027'],
        ['Pacific/Kiritimati', 'Nov 20, 2027'],
        [undefined, 'Nov 20, 2027'],
      ] as const) {
        expect(worldFactLines([since], { now, timeZone, userName: 'Sam' })).toEqual([
          `(you said on ${said}) Sam job: works at Beta, since Mon Dec 27`,
        ]);
      }
    }
  });

  it('names the weekday of a stored day by the calendar, whatever the host zone', () => {
    const now = Date.parse('2028-01-01T04:30:00Z');
    const since = fact('j1', { since: '2027-12-27' }); // a Monday
    const host = process.env.TZ;
    try {
      // Noon UTC on the 27th is already the 28th (a Tuesday) at UTC+14 and still the 27th at UTC-11
      for (const tz of ['Pacific/Kiritimati', 'Pacific/Pago_Pago', 'UTC']) {
        process.env.TZ = tz;
        expect(new Date('2027-12-27T12:00:00Z').getDate(), tz).toBe(
          tz === 'Pacific/Kiritimati' ? 28 : 27
        );
        expect(worldFactLines([since], { now, timeZone: 'UTC', userName: 'Sam' }), tz).toEqual([
          '(you said on Nov 20, 2027) Sam job: works at Beta, since Mon Dec 27',
        ]);
      }
    } finally {
      if (host === undefined) delete process.env.TZ;
      else process.env.TZ = host;
    }
  });
});
