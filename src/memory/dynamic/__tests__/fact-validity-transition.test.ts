/**
 * Issue #4664 Part 2: pure transition planner for the nightly upcoming-to-past
 * fact validity job.
 *
 * Covers:
 * - Dated events before, during, and after their validity window.
 * - Caller IANA time zone (never server or UTC) for pastDateLabel, including DST.
 * - Facts with invalidAt <= now and NO validAt ("until May") MUST transition.
 * - Undated facts (no invalidAt) and already-past / superseded / forgotten /
 *   corrected facts are never touched (idempotent).
 */
import { describe, expect, it } from 'vitest';
import { planPastTransitions, type ValidityFactRecord } from '../fact-validity-transition.js';

function pastDateLabelFor(validAt: string, timeZone: string | undefined): string | undefined {
  const [transition] = planPastTransitions(
    [{ id: 'f-label', factType: 'event', validAt, invalidAt: '2026-12-31T00:00:00.000Z' }],
    new Date('2027-01-01T00:00:00.000Z'),
    timeZone
  );
  return transition?.pastDateLabel;
}

/** "Interview Thursday", told Monday Dec 7 2026 in Asia/Tokyo. */
const interviewEvent: ValidityFactRecord = {
  id: 'f-interview',
  factType: 'event',
  validAt: '2026-12-09T15:00:00.000Z', // Thu Dec 10 00:00 JST (still Wed Dec 9 in UTC!)
  invalidAt: '2026-12-10T15:00:00.000Z', // Fri Dec 11 00:00 JST
};

/** "Staying with her sister until May" — has invalidAt, NO validAt. */
const stayUntilMay: ValidityFactRecord = {
  id: 'f-stay',
  factType: 'state',
  invalidAt: '2027-04-30T15:00:00.000Z', // May 1 00:00 JST
};

/** Undated fact — neither validAt nor invalidAt. */
const undatedFact: ValidityFactRecord = {
  id: 'f-undated',
  factType: 'attribute',
};

describe('pastDateLabel formatting (caller zone only, never server/UTC)', () => {
  it('formats Thursday Dec 10 in Tokyo even though validAt is Dec 9 in UTC', () => {
    expect(pastDateLabelFor('2026-12-09T15:00:00.000Z', 'Asia/Tokyo')).toBe('Thursday (Dec 10)');
    // Contrast: in UTC the same instant is Wednesday Dec 9 — proves caller zone is used.
    expect(pastDateLabelFor('2026-12-09T15:00:00.000Z', 'UTC')).toBe('Wednesday (Dec 9)');
  });

  it('returns undefined when no valid caller time zone is given (never server default)', () => {
    expect(pastDateLabelFor('2026-12-09T15:00:00.000Z', undefined)).toBeUndefined();
    expect(pastDateLabelFor('2026-12-09T15:00:00.000Z', '')).toBeUndefined();
    expect(pastDateLabelFor('2026-12-09T15:00:00.000Z', 'Not/A_Zone')).toBeUndefined();
  });

  it('handles DST fall-back and spring-forward boundaries in America/New_York', () => {
    // Monday Nov 2 2026 00:00 EST = 05:00Z
    expect(pastDateLabelFor('2026-11-02T05:00:00.000Z', 'America/New_York')).toBe('Monday (Nov 2)');
    // Monday Mar 9 2026 00:00 EDT = 04:00Z
    expect(pastDateLabelFor('2026-03-09T04:00:00.000Z', 'America/New_York')).toBe('Monday (Mar 9)');
  });
});

describe('planPastTransitions', () => {
  it('skips upcoming and ongoing events; transitions as soon as invalidAt <= now', () => {
    const tuesday = new Date('2026-12-08T03:00:00Z');
    const thursday = new Date('2026-12-10T03:00:00Z');
    const fridayExact = new Date('2026-12-10T15:00:00Z'); // Fri 00:00 JST
    const fridayNoon = new Date('2026-12-11T03:00:00Z');

    expect(planPastTransitions([interviewEvent], tuesday, 'Asia/Tokyo')).toEqual([]);
    expect(planPastTransitions([interviewEvent], thursday, 'Asia/Tokyo')).toEqual([]);
    expect(planPastTransitions([interviewEvent], fridayExact, 'Asia/Tokyo')).toEqual([
      {
        id: 'f-interview',
        validityState: 'past',
        pastAt: '2026-12-10T15:00:00.000Z',
        pastDateLabel: 'Thursday (Dec 10)',
      },
    ]);
    expect(planPastTransitions([interviewEvent], fridayNoon, 'Asia/Tokyo')).toEqual([
      {
        id: 'f-interview',
        validityState: 'past',
        pastAt: '2026-12-11T03:00:00.000Z',
        pastDateLabel: 'Thursday (Dec 10)',
      },
    ]);
  });

  it('transitions facts with invalidAt <= now even when validAt is absent ("until May")', () => {
    const april = new Date('2027-04-15T00:00:00Z');
    const may = new Date('2027-05-02T00:00:00Z');

    expect(planPastTransitions([stayUntilMay], april, 'Asia/Tokyo')).toEqual([]);
    expect(planPastTransitions([stayUntilMay], may, 'Asia/Tokyo')).toEqual([
      {
        id: 'f-stay',
        validityState: 'past',
        pastAt: '2027-05-02T00:00:00.000Z',
      },
    ]);
  });

  it('omits pastDateLabel when caller zone is missing or invalid, while still marking past', () => {
    const friday = new Date('2026-12-11T03:00:00Z');
    const [transition] = planPastTransitions([interviewEvent], friday, undefined);
    expect(transition).toStrictEqual({
      id: 'f-interview',
      validityState: 'past',
      pastAt: '2026-12-11T03:00:00.000Z',
    });
    expect(Object.keys(transition!)).not.toContain('pastDateLabel');
  });

  it('skips undated facts, validAt-only facts, already-past facts (idempotent), and closed facts', () => {
    const friday = new Date('2026-12-11T03:00:00Z');
    const facts: ValidityFactRecord[] = [
      undatedFact,
      { id: 'f-valid-only', factType: 'event', validAt: '2026-12-01T00:00:00.000Z' },
      { ...interviewEvent, id: 'f-already-past', validityState: 'past' },
      { ...interviewEvent, id: 'f-superseded', supersededAt: '2026-12-08T00:00:00.000Z' },
      { ...interviewEvent, id: 'f-forgotten', forgottenAt: '2026-12-08T00:00:00.000Z' },
      { ...interviewEvent, id: 'f-corrected', correctedAt: '2026-12-08T00:00:00.000Z' },
      { id: 'f-bad-date', factType: 'event', invalidAt: 'not-a-date' },
    ];
    expect(planPastTransitions(facts, friday, 'Asia/Tokyo')).toEqual([]);
  });

  it('honors caller DST fall-back boundary in America/New_York', () => {
    // Dentist appointment on Monday Nov 2 2026 (05:00Z..05:00Z next day EST)
    const dentist: ValidityFactRecord = {
      id: 'f-dentist',
      factType: 'event',
      validAt: '2026-11-02T05:00:00.000Z',
      invalidAt: '2026-11-03T05:00:00.000Z',
    };
    // Monday 11:30 PM EST = Tuesday 04:30Z UTC: still the day of the appointment!
    expect(
      planPastTransitions([dentist], new Date('2026-11-03T04:30:00Z'), 'America/New_York')
    ).toEqual([]);
    // Tuesday 00:01 AM EST = Tuesday 05:01Z UTC: now in the past.
    expect(
      planPastTransitions([dentist], new Date('2026-11-03T05:01:00Z'), 'America/New_York')
    ).toEqual([
      {
        id: 'f-dentist',
        validityState: 'past',
        pastAt: '2026-11-03T05:01:00.000Z',
        pastDateLabel: 'Monday (Nov 2)',
      },
    ]);
  });
});
