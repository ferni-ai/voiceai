/**
 * MEMORY_VALIDITY at extraction (#4664): a fact the caller dated is stored
 * with validAt / invalidAt on the caller's own calendar. Fictional caller
 * (Riley Test) and invented lines.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { warmTemporalParser } from '../../../understanding/temporal/resolve-time.js';
import { forgetCallerTimeZone, rememberCallerTimeZone } from '../../../utils/caller-time-zone.js';
import type { ExtractedFact } from '../deep-extraction-worker.js';
import { buildExtractionFirestoreWritePayloads } from '../extraction-firestore-docs.js';
import { closingTime, extractionValidity } from '../fact-validity.js';

/** Monday Dec 7 2026, 10:00 in Tokyo (UTC+9, no DST): never the test server's zone. */
const MONDAY_TOKYO = Date.parse('2026-12-07T01:00:00Z');
/** Friday Oct 30 2026, 12:00 in New York; clocks fall back on Sunday Nov 1. */
const FRIDAY_NY = Date.parse('2026-10-30T16:00:00Z');

const interview: ExtractedFact = {
  entityName: 'User',
  factType: 'event',
  key: 'job_interview',
  value: 'Job interview at Larkspur Labs',
  confidence: 0.9,
  temporalContext: 'Thursday',
};
const log = { debug: vi.fn() };

beforeAll(async () => {
  expect(await warmTemporalParser()).toBe(true); // "next month" and "May" need the parser
});

afterEach(() => {
  vi.unstubAllEnvs();
  forgetCallerTimeZone('riley-session', 'riley-test');
});

/**
 * What extraction would store for one fact, through the real entry: MEMORY_VALIDITY
 * on, `zone` remembered for the call (none when undefined), the turn said at `saidAt`.
 */
async function dated(
  when: string,
  value: string,
  saidAt: number,
  zone: string | undefined,
  factType: string
): Promise<object> {
  vi.stubEnv('MEMORY_VALIDITY', 'on');
  if (zone) rememberCallerTimeZone(zone, 'riley-session');
  const job = { sessionId: 'riley-session', timestamp: new Date(saidAt) };
  const read = await extractionValidity('riley-test', job);
  forgetCallerTimeZone('riley-session', 'riley-test');
  return read?.({ temporalContext: when, value, factType }) ?? {};
}

describe('a fact the caller dated, on their own calendar', () => {
  it('"interview Thursday" told on Monday is Thursday 00:00 to Friday 00:00 in Tokyo', async () => {
    expect(await dated('Thursday', interview.value, MONDAY_TOKYO, 'Asia/Tokyo', 'event')).toEqual({
      validAt: '2026-12-09T15:00:00.000Z',
      invalidAt: '2026-12-10T15:00:00.000Z',
    });
  });

  it('"moving next month" is the whole of January', async () => {
    expect(
      await dated('next month', 'Moving to a new apartment', MONDAY_TOKYO, 'Asia/Tokyo', 'event')
    ).toEqual({ validAt: '2026-12-31T15:00:00.000Z', invalidAt: '2027-01-31T15:00:00.000Z' });
  });

  it('"until May" ends the fact at the start of May, whatever kind of fact it is', async () => {
    const v = await dated(
      'until May',
      'Staying with her sister',
      MONDAY_TOKYO,
      'Asia/Tokyo',
      'state'
    );
    expect(v).toEqual({ invalidAt: '2027-04-30T15:00:00.000Z' });
  });

  it('across the fall-back: Monday is 05:00Z (EST), Sunday is 25 hours long', async () => {
    expect(
      await dated('Monday', 'Dentist appointment', FRIDAY_NY, 'America/New_York', 'event')
    ).toEqual({ validAt: '2026-11-02T05:00:00.000Z', invalidAt: '2026-11-03T05:00:00.000Z' });
    expect(await dated('Sunday', 'Family dinner', FRIDAY_NY, 'America/New_York', 'event')).toEqual({
      validAt: '2026-11-01T04:00:00.000Z',
      invalidAt: '2026-11-02T05:00:00.000Z',
    });
  });

  it('across the spring-forward: Sunday is 23 hours long, Monday is 04:00Z (EDT)', async () => {
    const fridaySpringNy = Date.parse('2026-03-06T17:00:00Z'); // Fri noon EST; clocks spring forward Sun Mar 8
    expect(
      await dated('Sunday', 'Spring brunch', fridaySpringNy, 'America/New_York', 'event')
    ).toEqual({
      validAt: '2026-03-08T05:00:00.000Z',
      invalidAt: '2026-03-09T04:00:00.000Z',
    });
    expect(
      await dated('Monday', 'Team kickoff', fridaySpringNy, 'America/New_York', 'event')
    ).toEqual({
      validAt: '2026-03-09T04:00:00.000Z',
      invalidAt: '2026-03-10T04:00:00.000Z',
    });
  });

  it('no known zone: no fields, never a UTC or server day', async () => {
    expect(await dated('Thursday', interview.value, MONDAY_TOKYO, undefined, 'event')).toEqual({});
    expect(await dated('Thursday', interview.value, MONDAY_TOKYO, 'Not/AZone', 'event')).toEqual(
      {}
    );
  });

  it('nothing that would close a fact still true: past events, non-events, since', async () => {
    const tokyo = (when: string, type: string, value = 'Got married') =>
      dated(when, value, MONDAY_TOKYO, 'Asia/Tokyo', type);
    expect(await tokyo('last year', 'relationship')).toEqual({});
    expect(await tokyo('last Thursday', 'event', 'Had a job interview')).toEqual({});
    expect(await tokyo('since March', 'event', 'Training for a marathon')).toEqual({});
    // control: one still ahead is dated
    expect(await tokyo('Thursday', 'event', 'Wedding rehearsal')).not.toEqual({});
  });

  it('event-only rule (#4687 E1): non-events with a future time get no validAt/invalidAt, while events do', async () => {
    for (const nonEventType of ['attribute', 'relationship', 'state', 'preference']) {
      expect(
        await dated('Thursday', 'Works at Larkspur Labs', MONDAY_TOKYO, 'Asia/Tokyo', nonEventType)
      ).toEqual({});
      expect(
        await dated('next month', 'Lives near Cedar Park', MONDAY_TOKYO, 'Asia/Tokyo', nonEventType)
      ).toEqual({});
    }
    // Paired positive controls: the exact same future phrases on an event DO get validAt/invalidAt.
    expect(
      await dated('Thursday', 'Job interview at Larkspur Labs', MONDAY_TOKYO, 'Asia/Tokyo', 'event')
    ).toEqual({
      validAt: '2026-12-09T15:00:00.000Z',
      invalidAt: '2026-12-10T15:00:00.000Z',
    });
    expect(
      await dated('next month', 'Moving to Cedar Park', MONDAY_TOKYO, 'Asia/Tokyo', 'event')
    ).toEqual({
      validAt: '2026-12-31T15:00:00.000Z',
      invalidAt: '2027-01-31T15:00:00.000Z',
    });
    // Contrast: "until X" applies to non-events as well.
    expect(
      await dated('until May', 'Subletting on Cedar Ave', MONDAY_TOKYO, 'Asia/Tokyo', 'attribute')
    ).toEqual({ invalidAt: '2027-04-30T15:00:00.000Z' });
  });
});

describe('extraction writes the fields only with MEMORY_VALIDITY on and a zone known', () => {
  const write = async (sessionId: string) => {
    const job = { sessionId, turnNumber: 3, timestamp: new Date(MONDAY_TOKYO) };
    const validity = await extractionValidity('riley-test', job);
    const result = { entities: [], facts: [interview], relationships: [] };
    const at = '2026-12-07T01:05:00.000Z';
    return buildExtractionFirestoreWritePayloads(
      'riley-test',
      result,
      { ...job, validity },
      at,
      log
    ).facts[0]!;
  };

  it('on, zone known: the stored fact carries validAt / invalidAt', async () => {
    vi.stubEnv('MEMORY_VALIDITY', 'on');
    rememberCallerTimeZone('Asia/Tokyo', 'riley-session');
    expect(await write('riley-session')).toMatchObject({
      validAt: '2026-12-09T15:00:00.000Z',
      invalidAt: '2026-12-10T15:00:00.000Z',
      temporalContext: 'Thursday',
    });
  });

  it('on, no zone for the call: the stored fact is as before', async () => {
    vi.stubEnv('MEMORY_VALIDITY', 'on');
    const doc = await write('riley-session');
    expect(Object.keys(doc)).not.toContain('validAt');
    expect(Object.keys(doc)).not.toContain('invalidAt');
  });

  it('off: the stored fact is byte for byte what it was', async () => {
    vi.stubEnv('MEMORY_VALIDITY', 'off');
    rememberCallerTimeZone('Asia/Tokyo', 'riley-session');
    const job = { sessionId: 'riley-session', turnNumber: 3 };
    const result = { entities: [], facts: [interview], relationships: [] };
    const at = '2026-12-07T01:05:00.000Z';
    const before = buildExtractionFirestoreWritePayloads('riley-test', result, job, at, log);
    expect(JSON.stringify(await write('riley-session'))).toBe(JSON.stringify(before.facts[0]));
  });
});

describe('closingTime', () => {
  it('a replaced fact ends when the newer one began, else when it was learned, never later', () => {
    const learned = '2026-12-09T02:00:00.000Z';
    expect(closingTime({}, { extractedAt: learned })).toBe(learned);
    const began = '2026-12-08T15:00:00.000Z';
    expect(closingTime({}, { validAt: began, extractedAt: learned })).toBe(began);
    const already = '2026-12-01T00:00:00.000Z';
    expect(closingTime({ invalidAt: already }, { extractedAt: learned })).toBe(already);
  });

  it('never ends a fact before it began, whatever start the newer one gives', () => {
    const learned = '2026-12-09T02:00:00.000Z';
    const longAgo = '2015-01-01T00:00:00.000Z';
    const olderLearned = '2026-08-01T18:00:00.000Z';
    const newer = { validAt: longAgo, extractedAt: learned };
    expect(closingTime({ extractedAt: olderLearned }, newer)).toBe(olderLearned);
    const olderBegan = '2026-03-01T00:00:00.000Z';
    expect(closingTime({ validAt: olderBegan, extractedAt: olderLearned }, newer)).toBe(olderBegan);
  });
});
