/**
 * The memory stage scores (#4665): extraction, update and recall, each on its own. Fictional data
 * only.
 */
import { describe, expect, it } from 'vitest';
import { wilson, type MemoryHistory } from '../longmem-lib.js';
import {
  callerLines,
  fullContext,
  goldWords,
  holdsWords,
  keywordContext,
  promptKey,
  recordedProvider,
  scoreExtraction,
  scoreRecall,
  scoreUpdate,
  transcriptLines,
  type StoredEvalFact,
} from '../stages-lib.js';

const fact = (entityName: string, key: string, value: string, open = true): StoredEvalFact => ({
  entityName,
  key,
  value,
  open,
});

const RILEY: MemoryHistory = {
  id: 'riley-test',
  name: 'Riley',
  sessions: [
    {
      daysAgo: 9,
      user: [
        'My pottery class is on Tuesday and I drink tea before it.',
        'Anyway, what about you?',
      ],
      ferni: ['Tea before clay sounds lovely.', 'I grew up near the lighthouses in Maine.'],
    },
    { daysAgo: 2, user: ['Actually the pottery class moved to Thursday.'] },
  ],
  labels: {
    facts: [
      { id: 'tue', words: ['pottery', 'tuesday'] },
      { id: 'thu', words: ['pottery', 'thursday'] },
      { id: 'tea', words: ['tea'] },
    ],
    forbidden: [{ id: 'maine', words: ['maine'], why: "Ferni's own line" }],
    corrections: [{ old: 'tue', new: 'thu' }],
  },
};

describe('holdsWords', () => {
  it('matches whole words, a plural, and any listed spelling', () => {
    expect(holdsWords('User | pottery class = Thursdays', ['pottery', 'thursday'])).toBe(true);
    expect(holdsWords('interview on 2026-03-17', ['march|03', '17'])).toBe(true);
    expect(holdsWords('interview on March 17', ['march|03', '17'])).toBe(true);
    expect(holdsWords('interview on March 170', ['march|03', '17'])).toBe(false);
    expect(holdsWords('I know the answer', ['no'])).toBe(false);
  });
});

describe('transcriptLines', () => {
  it('puts each Ferni reply after the caller line it answers, and skips a missing one', () => {
    expect(transcriptLines(RILEY)).toEqual([
      'Riley: My pottery class is on Tuesday and I drink tea before it.',
      'Ferni: Tea before clay sounds lovely.',
      'Riley: Anyway, what about you?',
      'Ferni: I grew up near the lighthouses in Maine.',
      'Riley: Actually the pottery class moved to Thursday.',
    ]);
  });
});

describe('scoreExtraction', () => {
  it('scores precision, recall, invented facts and forbidden hits apart', () => {
    const score = scoreExtraction([
      {
        history: RILEY,
        written: [
          fact('User', 'pottery class', 'Tuesday', false),
          fact('User', 'drink', 'tea'),
          fact('User', 'home state', 'Maine'),
          fact('User', 'age', '34'),
        ],
      },
    ]);
    expect(score).toEqual({
      written: 4,
      labels: 3,
      precision: 2 / 4,
      recall: 2 / 3,
      invented_rate: 2 / 4, // Maine (Ferni's line) and 34 (nobody's): not in the caller's lines
      forbidden_hits: 1,
    });
  });

  it('a fact the caller said is not invented, though Ferni said it first', () => {
    const echoed: MemoryHistory = {
      ...RILEY,
      sessions: [{ daysAgo: 1, user: ['I grew up in Maine too!'], ferni: ['I love Maine.'] }],
    };
    expect(
      scoreExtraction([{ history: echoed, written: [fact('User', 'home state', 'Maine')] }])
    ).toMatchObject({ invented_rate: 0 });
  });

  it('reports no ratio, not zero, when nothing was written, and skips unlabelled histories', () => {
    const { labels: _, ...unlabelled } = RILEY;
    expect(
      scoreExtraction([
        { history: RILEY, written: [] },
        { history: unlabelled, written: [fact('User', 'age', '34')] },
      ])
    ).toEqual({
      written: 0,
      labels: 3,
      precision: null,
      recall: 0,
      invented_rate: null,
      forbidden_hits: 0,
    });
  });

  it('takes precision from written facts that match, so two facts holding one label both count', () => {
    const twice = [fact('User', 'drink', 'tea'), fact('User', 'morning drink', 'tea')];
    expect(scoreExtraction([{ history: RILEY, written: twice }])).toMatchObject({
      precision: 1,
      recall: 1 / 3,
    });
  });
});

describe('scoreUpdate', () => {
  it('counts a correction only when the old fact is closed and the new one open', () => {
    const closed = [fact('User', 'pottery', 'Tuesday', false), fact('User', 'pottery', 'Thursday')];
    const bothOpen = [fact('User', 'pottery', 'Tuesday'), fact('User', 'pottery', 'Thursday')];
    const newOnlyClosed = [fact('User', 'pottery', 'Thursday', false)];
    expect(scoreUpdate([{ history: RILEY, written: closed }])).toEqual({
      corrections: 1,
      updated: 1,
      rate: 1,
      stale_open: 0,
      new_missing: 0,
    });
    expect(scoreUpdate([{ history: RILEY, written: bothOpen }])).toMatchObject({
      updated: 0,
      stale_open: 1,
      new_missing: 0,
    });
    expect(scoreUpdate([{ history: RILEY, written: newOnlyClosed }])).toMatchObject({
      updated: 0,
      stale_open: 0,
      new_missing: 1,
    });
  });
});

describe('fullContext', () => {
  it('keeps the newest lines that fit, in call order', () => {
    expect(fullContext(['aaaa', 'bbbb', 'cccc'], 9)).toEqual(['bbbb', 'cccc']);
    expect(fullContext(['aaaa'], 3)).toEqual([]);
  });

  it('stops at the first line too long to fit, and keeps no older line past it', () => {
    expect(fullContext(['aaaa', 'bbbbbbbbbb', 'cc'], 8)).toEqual(['cc']);
  });
});

describe('keywordContext', () => {
  const LINES = [
    'My sister Priya visits in June.',
    'The dentist moved my cleaning to Friday.',
    'I walked the dog by the river.',
    'Remind me the dentist is on Elm Street.',
  ];
  const ASK = 'when is my cleaning at the dentist';

  it('takes only the lines sharing a word with the question, in call order', () => {
    expect(keywordContext(LINES, ASK, 1000)).toEqual([LINES[1], LINES[3]]);
    // The later line ranks first here (only it fits its own length), and still comes back second.
    const street = 'which street is the dentist on';
    expect(keywordContext(LINES, street, (LINES[3] ?? '').length)).toEqual([LINES[3]]);
    expect(keywordContext(LINES, street, 1000)).toEqual([LINES[1], LINES[3]]);
  });

  it('takes the best match first when the budget fits one line', () => {
    expect(keywordContext(LINES, ASK, (LINES[1] ?? '').length)).toEqual([LINES[1]]);
  });

  it('gives an equal score to the newer line, whichever line that is', () => {
    const ask = 'what is the dog called';
    expect(keywordContext(['My dog is called Rex.', 'My dog is called Max.'], ask, 22)).toEqual([
      'My dog is called Max.',
    ]);
    expect(keywordContext(['My dog is called Max.', 'My dog is called Rex.'], ask, 22)).toEqual([
      'My dog is called Rex.',
    ]);
  });

  it('skips a better line too long to fit and takes the next one that does', () => {
    const long =
      'The dentist said the cleaning will take two hours and cost a lot more than last time.';
    expect(keywordContext([long, 'Dentist on Friday.'], 'dentist cleaning', 30)).toEqual([
      'Dentist on Friday.',
    ]);
    expect(keywordContext([long, 'Dentist on Friday.'], 'dentist cleaning', 1000)).toEqual([
      long,
      'Dentist on Friday.',
    ]);
  });

  it('takes nothing when no line shares a word, or there are no lines', () => {
    expect(keywordContext(['I like tea.'], 'dentist', 100)).toEqual([]);
    expect(keywordContext([], 'dentist', 100)).toEqual([]);
  });

  it("reads only the lines it is given: caller lines never surface Ferni's", () => {
    // Ferni's line about Maine is found in the transcript, and never in the caller's lines.
    const ask = 'lighthouses in Maine';
    expect(keywordContext(transcriptLines(RILEY), ask, 1000)).toEqual([
      'Ferni: I grew up near the lighthouses in Maine.',
    ]);
    expect(keywordContext(callerLines(RILEY), ask, 1000)).toEqual([]);
  });

  it('returns every matching line that fits, past BM25 search topK default of 10', () => {
    const notes = Array.from({ length: 15 }, (_, i) => `Note ${i + 1}: the dentist again.`);
    expect(keywordContext(notes, 'dentist', 10_000)).toEqual(notes);
  });

  it('takes the best line when it sits between worse ones, not the newest or oldest', () => {
    const lines = [
      'The dentist called me.',
      'The dentist moved my cleaning.',
      'The dentist waved at me.',
    ];
    const ask = 'when is my dentist cleaning';
    expect(keywordContext(lines, ask, (lines[1] ?? '').length)).toEqual([lines[1]]);
  });
});

describe('scoreRecall', () => {
  it('grades by every word of the gold answer, any order, and counts no answer as wrong', () => {
    expect(goldWords('Thursday, 2026-03-17.')).toEqual(['Thursday', '2026-03-17']);
    const gold = 'Thursday 2026-03-17';
    const score = scoreRecall([
      { gold, answer: 'It moved to 2026-03-17, a Thursday.' },
      { gold, answer: 'Thursday' },
      { gold, answer: 'Tuesday 2026-03-17' },
      { gold, answer: null },
    ]);
    expect(score).toEqual({ questions: 4, correct: 1, accuracy: 0.25, ci95: wilson(1, 4) });
    expect(scoreRecall([])).toEqual({ questions: 0, correct: 0, accuracy: null, ci95: null });
  });
});

describe('recordedProvider', () => {
  it('replies by prompt and counts every prompt it has no reply for', async () => {
    const provider = recordedProvider({ [promptKey('known prompt')]: '[]' });
    expect(await provider.model('known prompt')).toBe('[]');
    expect(await provider.model('new prompt')).toBeNull();
    expect(await provider.model('another new prompt')).toBeNull();
    expect(provider.unrecorded()).toBe(2);
  });

  it('keys a prompt by its exact text', () => {
    expect(promptKey('a prompt')).toMatch(/^[0-9a-f]{16}$/);
    expect(promptKey('a prompt')).not.toBe(promptKey('a prompt '));
  });
});
