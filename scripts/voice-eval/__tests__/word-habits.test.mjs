import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { computeHumanness } from '../humanness.mjs';
import { humannessValue } from '../nightly/humanness-bar.mjs';

// A synthetic call (fictional names): Ferni greets, then answers each caller line in turn.
const call = (lines, replies) => {
  const events = [{ who: 'agent', text: 'Hey, good to hear you.', t: 100 }];
  replies.forEach((r, i) => {
    events.push({ who: 'user', text: lines[i], t: 1000 * (i + 1) });
    events.push({ who: 'agent', text: r, t: 1000 * (i + 1) + 500 });
  });
  return { userSpeech: [[900, 950]], events };
};

const LINES = [
  'My sister Ines got the job in Porto.',
  'I keep putting off the garden.',
  'The landlord still has not fixed the heater.',
  'I think I might take a pottery class.',
];

describe('leadIns', () => {
  it('counts each lead-in per 1,000 of Ferni’s words, "i mean" as two words', () => {
    // 4 replies, 40 words, 2 x "honestly" + 1 x "i mean" + 1 x "actually".
    const m = computeHumanness([
      call(LINES, [
        'Honestly, that is wonderful news for her and for you.',
        'I mean, the garden will still be there next week.',
        'Honestly that heater should have been fixed a month ago.',
        'A pottery class actually sounds like a really lovely idea.',
      ]),
    ]);
    expect(m.leadIns.honestly).toBe(50);
    expect(m.leadIns.i_mean).toBe(25);
    expect(m.leadIns.actually).toBe(25);
    expect(m.leadIns.total).toBe(100);
    expect(m.leadIns.frankly).toBe(0);
  });

  it('matches whole words only', () => {
    const m = computeHumanness([call(LINES, ['The meaning of factually honest work matters.'])]);
    expect(m.leadIns.total).toBe(0);
  });

  it('is a field the nightly bar can read', () => {
    const runs = [{ run: call(LINES, ['Honestly, good for her.']) }];
    expect(humannessValue(runs, 'leadIns.honestly').value).toBe(250);
  });

  it('budgets the same words as the lead-in gate', () => {
    const src = readFileSync(
      new URL('../../../src/agents/personas/lead-in-gate.ts', import.meta.url),
      'utf8'
    );
    const alt = src.match(/const ANY_LEAD_IN =\s*\/\\b\(([^)]+)\)/)[1];
    const gate = alt.split('|').map((w) => w.replace('\\s+', ' '));
    const counted = Object.keys(computeHumanness([call(LINES, ['Fine.'])]).leadIns)
      .filter((k) => k !== 'total')
      .map((k) => k.replace('_', ' '));
    expect([...gate].sort()).toEqual(counted.sort());
  });
});

describe('repeatedPhraseRate', () => {
  it('counts a turn that reuses a three-word phrase from an earlier turn', () => {
    const m = computeHumanness([
      call(LINES, [
        'That is such a brilliant step for her.',
        'That is such a brilliant step for you.',
        'Ugh, landlords. Call him again tomorrow.',
        'Pottery would be fun.',
      ]),
    ]);
    // Three turns have an earlier one; only the second repeats ("such a brilliant", "a brilliant step").
    expect(m.repeatedPhraseRate).toBe(0.33);
  });

  it('does not count echoing the caller, glue words, or another call', () => {
    const glue = call(LINES, ['I do not know.', 'I do not know.']);
    const echo = call(
      ['I keep putting off the garden.', 'Putting off the garden again, yes.'],
      ['You keep putting off the garden?', 'Putting off the garden happens.']
    );
    const first = call(LINES, ['What a lovely garden plan.']);
    const second = call(LINES, ['What a lovely garden plan.']);
    expect(computeHumanness([glue]).repeatedPhraseRate).toBe(0);
    expect(computeHumanness([echo]).repeatedPhraseRate).toBe(0);
    expect(computeHumanness([first, second]).repeatedPhraseRate).toBeNull();
  });
});
