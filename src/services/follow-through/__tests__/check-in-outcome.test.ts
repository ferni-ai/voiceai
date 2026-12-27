import { describe, expect, it } from 'vitest';

import { checkInOutcome, inBrief, SAID_MAX, withCheckInAnswer } from '../check-in-outcome.js';
import { followUp } from './fixtures.js';

const NOW = new Date('2026-10-14T18:00:00.000Z');

describe('checkInOutcome: did the promised thing happen', () => {
  it.each([
    ['yeah I did', 'kept'],
    ['done, finally', 'kept'],
    ['I did some of it', 'partly'],
    ['got about halfway through', 'partly'],
    ['I got started on it but it is not finished', 'partly'],
    ['not yet, maybe tomorrow', 'not-yet'],
    ["haven't, I'll do it this weekend", 'not-yet'],
  ] as const)('"%s" is %s', (reply, outcome) => {
    expect(checkInOutcome(reply)).toBe(outcome);
  });

  it('a let-it-go, an unclear reply or silence records nothing', () => {
    for (const reply of ['ugh, forget it', 'some of it, never mind', 'hmm', '   ', "I didn't"])
      expect(checkInOutcome(reply)).toBeNull();
  });

  it('whole words only: "partying" is not "partly", "started" is not "restarted"', () => {
    expect(checkInOutcome('partying all weekend')).toBeNull();
    expect(checkInOutcome('my laptop restarted')).toBeNull();
  });
});

describe('inBrief: their words, short and with no contact details', () => {
  it('blanks a phone number and an email', () => {
    const said = inBrief('I did, I texted her at 555-0142 and jo@example.com');
    expect(said).not.toMatch(/0142|example\.com/);
    expect(said).toMatch(/^I did, I texted her at/);
  });

  it(`clips at a word boundary to ${SAID_MAX} chars, with no ellipsis`, () => {
    const said = inBrief(`${'went for a long run '.repeat(20)}  and it felt great`);
    expect(said.length).toBeLessThanOrEqual(SAID_MAX);
    expect(said).toMatch(/run$/);
    expect(said).not.toMatch(/…|\.\.\./);
  });
});

describe('withCheckInAnswer: the answer is recorded on the follow-up', () => {
  it('appends one answered ask with the outcome and their words', () => {
    const f = followUp({ kind: 'commitment', status: 'surfaced' });
    const next = withCheckInAnswer(
      f,
      { outcome: 'partly', said: 'did two of the three runs', sessionId: 's1', personaId: '' },
      NOW
    );
    expect(next.asks).toEqual([
      {
        at: NOW.toISOString(),
        via: 'opener',
        personaId: '',
        sessionId: 's1',
        outcome: 'partly',
        said: 'did two of the three runs',
        answeredAt: NOW.toISOString(),
        by: 'live',
      },
    ]);
    expect(next.status).toBe('surfaced');
  });

  it('kept and not yet also carry the matching ask answer', () => {
    const f = followUp({ asks: [{ at: 'x', via: 'opener', personaId: '', sessionId: 's0' }] });
    const kept = withCheckInAnswer(f, { outcome: 'kept', said: 'yes', sessionId: 's1' }, NOW);
    expect(kept.asks).toHaveLength(2);
    expect(kept.asks?.[1]).toMatchObject({ outcome: 'kept', answer: 'done' });
    const later = withCheckInAnswer(f, { outcome: 'not-yet', said: 'no', sessionId: 's1' }, NOW);
    expect(later.asks?.[1]).toMatchObject({ outcome: 'not-yet', answer: 'not-yet' });
  });

  it('moves updatedAt on, so a writer holding the older copy cannot save over the answer', () => {
    const f = followUp({ status: 'surfaced', updatedAt: '2026-10-01T00:00:00.000Z' });
    const next = withCheckInAnswer(f, { outcome: 'partly', said: 'some', sessionId: 's1' }, NOW);
    expect(next.updatedAt).toBe(NOW.toISOString());
  });
});
