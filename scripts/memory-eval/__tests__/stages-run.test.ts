/**
 * The stage runner (stages-run.ts) with stub deps: what it writes, which note each recall arm
 * answers from, and how supersession closes a fact. All callers and facts are invented.
 */
import { describe, expect, it, vi } from 'vitest';
import type { MemoryHistory } from '../longmem-lib.js';
import { mapSupersessionStore, runStages, type StageCases, type StageDeps } from '../stages-run.js';
import type { WrittenFacts } from '../worker-write.js';

const JUNO: MemoryHistory = {
  id: 'juno',
  name: 'Juno',
  sessions: [
    {
      daysAgo: 9,
      user: ['I teach violin on Tuesdays.', 'My cat is called Pip.'],
      ferni: ['I play the cello myself.'],
    },
    { daysAgo: 2, user: ['I moved my lessons to Thursdays now.'] },
  ],
  labels: {
    facts: [
      { id: 'tue', words: ['tuesday'] },
      { id: 'thu', words: ['thursday'] },
      { id: 'cat', words: ['pip'] },
    ],
    forbidden: [{ id: 'cello', words: ['cello'], why: "Ferni's own line" }],
    corrections: [{ old: 'tue', new: 'thu' }],
  },
};

const FILE: StageCases = {
  runDate: '2026-04-01',
  histories: [JUNO],
  cases: [
    {
      history: 'juno',
      category: 'single-session',
      ask: 'what is my cat called',
      gold: () => 'Pip',
    },
  ],
};

/** A writer that stores each line as one fact, keyed by the line, and records what it was given. */
function lineWriter(seen: string[]): StageDeps['writer'] {
  return (_userId, facts) => (sessionId, turn, line, at) => {
    seen.push(line);
    facts.set(`${sessionId}-${turn}`, {
      entityName: 'Juno',
      key: 'said',
      value: line,
      extractedAt: at.toISOString(),
    });
    return Promise.resolve();
  };
}

/** The model echoes the remembered note back, so an arm is right only if its note held the answer. */
const echoNote =
  (prompts: string[]): StageDeps['model'] =>
  (prompt) => {
    prompts.push(prompt);
    const note = /earlier calls:\n([\s\S]*?)\n\nJuno asks/.exec(prompt)?.[1] ?? '';
    return Promise.resolve(note === '(nothing)' ? '' : note);
  };

const baseDeps = (over: Partial<StageDeps> = {}): StageDeps => ({
  model: () => Promise.resolve(null),
  writer: lineWriter([]),
  recallNote: () => Promise.resolve(null),
  budget: 1000,
  ...over,
});

describe('runStages', () => {
  it('prints extraction, update, then recall for each arm, pooled over every file', async () => {
    const lines = await runStages([FILE, { ...FILE, runDate: '2026-05-01' }], baseDeps());
    expect(lines.map((l) => (l.stage === 'recall' ? `recall:${l.arm}` : l.stage))).toEqual([
      'extraction',
      'update',
      'recall:ours',
      'recall:keyword',
      'recall:full',
    ]);
    expect(lines[0]).toMatchObject({ written: 6, labels: 6 });
    for (const l of lines.slice(2)) expect(l).toMatchObject({ questions: 2 });
  });

  it("writes only the caller's lines, never Ferni's, in call order", async () => {
    const seen: string[] = [];
    await runStages([FILE], baseDeps({ writer: lineWriter(seen) }));
    expect(seen).toEqual([
      'I teach violin on Tuesdays.',
      'My cat is called Pip.',
      'I moved my lessons to Thursdays now.',
    ]);
  });

  it('hands each graded answer to onAnswer once per arm, with the case and its gold', async () => {
    const seen: Array<[string, string, string, string | null]> = [];
    await runStages(
      [FILE],
      baseDeps({
        model: echoNote([]),
        onAnswer: (c, arm, gold, answer) => seen.push([c.ask, arm, gold, answer]),
      })
    );
    expect(seen.map(([ask, arm, gold]) => [ask, arm, gold])).toEqual([
      ['what is my cat called', 'ours', 'Pip'],
      ['what is my cat called', 'keyword', 'Pip'],
      ['what is my cat called', 'full', 'Pip'],
    ]);
    // Ours had no note to answer from; both baselines answered from notes holding "Pip".
    expect(seen.map(([, , , answer]) => answer?.includes('Pip') ?? false)).toEqual([
      false,
      true,
      true,
    ]);
    const silent: Array<string | null> = [];
    await runStages([FILE], baseDeps({ onAnswer: (_c, _arm, _gold, a) => silent.push(a) }));
    expect(silent).toEqual([null, null, null]);
  });

  it('logs and counts an onAnswer that throws, and still makes every call and scores every arm', async () => {
    const errors: string[] = [];
    const spy = vi.spyOn(console, 'error').mockImplementation((m: unknown) => {
      errors.push(String(m));
    });
    const calls: string[] = [];
    try {
      const lines = await runStages(
        [FILE, { ...FILE, runDate: '2026-05-01' }],
        baseDeps({
          model: echoNote([]),
          onAnswer: (_c, arm) => {
            calls.push(arm);
            if (arm === 'keyword') throw new Error('hook broke');
          },
        })
      );
      expect(calls).toEqual(['ours', 'keyword', 'full', 'ours', 'keyword', 'full']);
      for (const l of lines.slice(2)) expect(l).toMatchObject({ questions: 2 });
      // The arm whose hook threw is still scored: its notes held "Pip" both times.
      expect(lines[3]).toMatchObject({ stage: 'recall', arm: 'keyword', correct: 2 });
    } finally {
      spy.mockRestore();
    }
    expect(errors).toEqual([
      'onAnswer threw on juno (keyword): Error: hook broke',
      'onAnswer threw on juno (keyword): Error: hook broke',
      '2 onAnswer calls threw; the run went on',
    ]);
  });

  it('answers each arm from its own note: ours from recall, keyword from caller lines', async () => {
    const prompts: string[] = [];
    const lines = await runStages(
      [FILE],
      baseDeps({
        model: echoNote(prompts),
        recallNote: () => Promise.resolve(null),
      })
    );
    const correct = Object.fromEntries(
      lines.flatMap((l) => (l.stage === 'recall' ? [[l.arm, l.correct]] : []))
    );
    // Our recall gave no note, so ours has nothing to say; both baselines hold "Pip".
    expect(correct).toEqual({ ours: 0, keyword: 1, full: 1 });
    expect(prompts).toHaveLength(3);
    expect(prompts.every((p) => p.includes('what is my cat called'))).toBe(true);
  });

  it('gives our recall the question and everything written, and answers from its note', async () => {
    const asked: Array<[string, number]> = [];
    const recallNote: StageDeps['recallNote'] = (_h, facts, ask) => {
      asked.push([ask, facts.size]);
      return Promise.resolve('Her cat is Pip.');
    };
    const lines = await runStages([FILE], baseDeps({ model: echoNote([]), recallNote }));
    expect(asked).toEqual([['what is my cat called', 3]]);
    expect(lines[2]).toMatchObject({
      stage: 'recall',
      arm: 'ours',
      correct: 1,
    });
  });

  it('caps the full baseline at the budget, so an old line falls out of its note', async () => {
    const prompts: string[] = [];
    const lines = await runStages([FILE], baseDeps({ model: echoNote(prompts), budget: 45 }));
    const full = lines.find((l) => l.stage === 'recall' && l.arm === 'full');
    expect(full && 'correct' in full ? full.correct : -1).toBe(0);
    expect(prompts[2]).toContain('Juno: I moved my lessons to Thursdays now.');
    expect(prompts[2]).not.toContain('Pip');
  });

  it("keeps Ferni's own line out of the keyword note, and in the full transcript's", async () => {
    const ask = {
      history: 'juno',
      category: 'single-session' as const,
      ask: 'do I play the cello',
    };
    const file = { ...FILE, cases: [{ ...ask, gold: () => 'cello' }] };
    const prompts: string[] = [];
    const lines = await runStages([file], baseDeps({ model: echoNote(prompts) }));
    // The question names the cello, so BM25 over the transcript would find Ferni's line.
    expect(prompts[1]).not.toContain('I play the cello myself');
    expect(prompts[2]).toContain('Ferni: I play the cello myself.');
    expect(lines.slice(3).map((l) => ('correct' in l ? l.correct : -1))).toEqual([0, 1]);
  });

  it('runs supersession after each session, and a closed fact scores as updated', async () => {
    const calls: string[] = [];
    const supersede: StageDeps['supersede'] = async (userId, facts, at) => {
      calls.push(at.toISOString());
      const store = mapSupersessionStore(facts);
      const [newest, ...older] = await store.facts(userId);
      const tue = older.find((f) => f.value.includes('Tuesdays'));
      if (newest?.value.includes('Thursdays') && tue) {
        await store.markSuperseded(userId, [{ id: tue.id, by: newest.id }], at.toISOString());
      }
    };
    const without = await runStages([FILE], baseDeps());
    const withIt = await runStages([FILE], baseDeps({ supersede }));
    expect(calls).toEqual(['2026-03-23T18:00:00.000Z', '2026-03-30T18:00:00.000Z']);
    expect(without[1]).toMatchObject({
      stage: 'update',
      supersession: 'off',
      updated: 0,
      stale_open: 1,
    });
    expect(withIt[1]).toMatchObject({
      stage: 'update',
      supersession: 'on',
      updated: 1,
      stale_open: 0,
    });
  });

  it("asks each question once, of its own history, so its recall sees only that history's facts", async () => {
    const vega: MemoryHistory = {
      id: 'vega',
      name: 'Vega',
      sessions: [{ daysAgo: 4, user: ['My bike is a red Bianchi.'] }],
    };
    const file: StageCases = {
      ...FILE,
      histories: [JUNO, vega],
      cases: [
        ...FILE.cases,
        {
          history: 'vega',
          category: 'single-session',
          ask: 'what bike do I ride',
          gold: () => 'Bianchi',
        },
      ],
    };
    const seen: Array<[string, string, string[]]> = [];
    const recallNote: StageDeps['recallNote'] = (h, facts, ask) => {
      seen.push([h.id, ask, [...facts.values()].map((f) => String(f.value))]);
      return Promise.resolve(null);
    };
    await runStages([file], baseDeps({ recallNote }));
    expect(seen).toEqual([
      [
        'juno',
        'what is my cat called',
        [
          'I teach violin on Tuesdays.',
          'My cat is called Pip.',
          'I moved my lessons to Thursdays now.',
        ],
      ],
      ['vega', 'what bike do I ride', ['My bike is a red Bianchi.']],
    ]);
  });

  it('keeps the keyword note within the budget when more caller lines match than fit', async () => {
    const said = [
      'My garden has tomatoes this year.',
      'The garden tomatoes need water daily.',
      'I gave garden tomatoes to my neighbour.',
    ];
    const budget = 60;
    // Every line matches the question and fits alone, but no two fit together.
    expect(said.join('\n').length).toBeGreaterThan(budget);
    const garden: StageCases = {
      runDate: FILE.runDate,
      histories: [{ id: 'juno', name: 'Juno', sessions: [{ daysAgo: 6, user: said }] }],
      cases: [
        {
          history: 'juno',
          category: 'single-session',
          ask: 'what about my garden tomatoes',
          gold: () => 'tomatoes',
        },
      ],
    };
    const prompts: string[] = [];
    await runStages([garden], baseDeps({ model: echoNote(prompts), budget }));
    const note = /earlier calls:\n([\s\S]*?)\n\nJuno asks/.exec(prompts[1] ?? '')?.[1] ?? '';
    expect(said).toContain(note);
    expect(note.length).toBeLessThanOrEqual(budget);
  });
});

describe('mapSupersessionStore', () => {
  it('reads facts newest first, marks by id, and keeps a cursor per caller', async () => {
    const facts: WrittenFacts = new Map([
      [
        'a',
        {
          entityName: 'Juno',
          key: 'k',
          value: 'old',
          extractedAt: '2026-03-01T00:00:00Z',
        },
      ],
      [
        'b',
        {
          entityName: 'Juno',
          key: 'k',
          value: 'new',
          extractedAt: '2026-03-05T00:00:00Z',
        },
      ],
    ]);
    const store = mapSupersessionStore(facts);
    expect((await store.facts('u')).map((f) => f.id)).toEqual(['b', 'a']);
    await store.markSuperseded(
      'u',
      [
        { id: 'a', by: 'b' },
        { id: 'gone', by: 'b' },
      ],
      'T'
    );
    expect(facts.get('a')).toMatchObject({
      supersededAt: 'T',
      supersededBy: 'b',
    });
    expect(facts.has('gone')).toBe(false);
    expect((await store.facts('u')).find((f) => f.id === 'a')?.supersededAt).toBe('T');
    expect(await store.cursor('u')).toBeUndefined();
    await store.setCursor('u', 'C');
    expect(await store.cursor('u')).toBe('C');
    expect(await store.cursor('other')).toBeUndefined();
  });
});
