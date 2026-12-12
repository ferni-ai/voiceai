import { describe, expect, it } from 'vitest';
import { turnsOf } from '../humanness.mjs';
import { transcriptOf } from '../judge.mjs';
import { baselineOf, runOf } from '../human-calls.mjs';

// Fictional call between two made-up friends.
const CALL = `Dana: Hey, you around?
Robin: Yeah, just got back from the vet with Pickles.
Dana: Oh no, is she okay?
Robin: She's fine. She ate a sock.
again, the blue one.
Dana: Classic Pickles.`;

describe('human-calls runOf', () => {
  it('makes the named friend the judged speaker and keeps the call in order', () => {
    const run = runOf(CALL, { friend: 'dana' });
    expect(run.events.map((e) => e.who)).toEqual(['agent', 'user', 'agent', 'user', 'agent']);
    expect(run.events[3].text).toBe("She's fine. She ate a sock. again, the blue one.");
    expect(run.meta).toMatchObject({ persona: 'ferni', human: true });
  });

  it('reads the same way the judge reads a Ferni call, opening line included', () => {
    const run = runOf(CALL, { friend: 'Dana' });
    expect(turnsOf(run, { greeting: true }).map((t) => t.who)).toEqual([
      'agent',
      'user',
      'agent',
      'user',
      'agent',
    ]);
    const shown = transcriptOf(run, 'Ferni', { sounds: false }).split('\n');
    expect(shown[0]).toBe('1. FERNI (answering the call): Hey, you around?');
    expect(shown[1]).toBe('2. CALLER: Yeah, just got back from the vet with Pickles.');
  });

  it('refuses a transcript with no line from the friend or from anyone else', () => {
    expect(() => runOf(CALL, { friend: 'Sam' })).toThrow(/no line from "Sam"/);
    expect(() => runOf('Dana: hello\nDana: anyone?', { friend: 'Dana' })).toThrow(/anyone else/);
  });
});

describe('human-calls baselineOf', () => {
  it('averages each dimension and humanLikelihood over the verdicts that scored it', () => {
    const b = baselineOf([
      { scores: { empathy: 4, recall: null }, humanLikelihood: 0.8 },
      { scores: { empathy: 3 }, humanLikelihood: 0.6 },
    ]);
    expect(b.empathy).toBe(3.5);
    expect(b.recall).toBeNull();
    expect(b.humanLikelihood).toBe(0.7);
    expect(b.calls).toBe(2);
  });
});
