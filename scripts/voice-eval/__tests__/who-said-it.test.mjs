import { describe, expect, it } from 'vitest';
import {
  TEAM,
  rosterOf,
  summaryLine,
  capPerPersona,
  masked,
  promptFor,
  samplesOf,
  score,
  teamNames,
} from '../who-said-it.mjs';

const LONG = (s) => `${s} and that is a thing I keep thinking about when the evening gets quiet.`;
const NAMES = teamNames([
  { label: 'Jordan', fullName: 'Jordan Taylor' },
  { label: 'Maya', fullName: 'Maya Santos' },
]);

function run(persona, events, data = []) {
  return { meta: { persona }, userSpeech: [[1]], events, data };
}

describe('masked', () => {
  it('masks every teammate name as a whole word only', () => {
    expect(masked('Jordan said Maya and Ferni would come. Jordanian food.', NAMES)).toBe(
      '[name] said [name] and [name] would come. Jordanian food.'
    );
  });
});

describe('samplesOf', () => {
  it('groups three long replies by the call persona with the caller line before each', () => {
    const events = [];
    for (let i = 0; i < 6; i++) {
      events.push({ who: 'user', t: 10 + i * 10, text: `caller ${i}` });
      events.push({ who: 'agent', t: 15 + i * 10, text: LONG(`Jordan here, reply ${i}`) });
    }
    const samples = samplesOf(run('jordan-taylor', events), NAMES);
    expect(samples).toHaveLength(2);
    expect(samples[0].persona).toBe('jordan-taylor');
    expect(samples[0].lines[0]).toEqual({
      caller: 'caller 0',
      reply: LONG('[name] here, reply 0'),
    });
  });

  it('skips short replies and drops a teammate turn after a handoff', () => {
    const events = [
      { who: 'user', t: 10, text: 'hi' },
      { who: 'agent', t: 12, text: 'Mm.' },
      { who: 'user', t: 20, text: 'one' },
      { who: 'agent', t: 22, text: LONG('first') },
      { who: 'user', t: 30, text: 'two' },
      { who: 'agent', t: 32, text: LONG('second') },
      { who: 'user', t: 40, text: 'get maya' },
      { who: 'agent', t: 45, text: LONG('maya now') },
      { who: 'user', t: 50, text: 'three' },
      { who: 'agent', t: 55, text: LONG('maya again') },
    ];
    const data = [{ t: 44, payload: { type: 'handoff_complete', target: 'maya-santos' } }];
    expect(samplesOf(run('jordan-taylor', events, data), NAMES)).toHaveLength(0);
  });
});

describe('score', () => {
  it('counts accuracy overall, per persona and in a confusion table', () => {
    const s = score([
      { persona: 'ferni', guess: 'ferni' },
      { persona: 'ferni', guess: 'jordan-taylor' },
      { persona: 'alex-chen', guess: 'alex-chen' },
      { persona: 'alex-chen', guess: 'alex-chen' },
    ]);
    expect(s.accuracy).toBe(0.75);
    expect(s.chance).toBe(1 / TEAM.length);
    expect(s.byPersona.ferni).toEqual({ n: 2, right: 1, accuracy: 0.5 });
    expect(s.confusion.ferni).toEqual({ ferni: 1, 'jordan-taylor': 1 });
  });
});

describe('capPerPersona and promptFor', () => {
  it('keeps at most `per` samples for each persona', () => {
    const s = ['ferni', 'ferni', 'ferni', 'maya-santos'].map((persona) => ({ persona, lines: [] }));
    expect(capPerPersona(s, 2).map((x) => x.persona)).toEqual(['ferni', 'ferni', 'maya-santos']);
  });

  it('numbers the roster and carries the masked talk', () => {
    const p = promptFor({ lines: [{ caller: 'hey', reply: 'hi from [name]' }] }, [
      { label: 'Ferni', role: 'host' },
      { label: 'Maya', role: 'habits' },
    ]);
    expect(p).toContain('1. Ferni: host\n2. Maya: habits');
    expect(p).toContain('Speaker: hi from [name]');
  });
});

describe('teamNames on the real roster', () => {
  const names = teamNames(rosterOf());

  it('masks name aliases such as surnames and nicknames', () => {
    for (const n of ['Patel', 'jack', 'jackie', 'Caldwell', 'Holloway', 'Henry', 'Nate']) {
      expect(names.map((x) => x.toLowerCase())).toContain(n.toLowerCase());
    }
    expect(masked('Jackie and Patel said so', names)).toBe('[name] and [name] said so');
  });

  it('leaves role aliases as ordinary words', () => {
    expect(masked('a life coach with some wisdom', names)).toBe('a life coach with some wisdom');
  });
});

describe('summaryLine', () => {
  it('says no samples instead of 0% when nothing was judged', () => {
    expect(summaryLine({ n: 0, accuracy: null })).toBe('no samples');
    expect(summaryLine({ n: 4, accuracy: 0.75 })).toBe('4 samples, accuracy 75% (chance 13%)');
  });
});
