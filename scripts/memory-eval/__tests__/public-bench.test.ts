/**
 * LongMemEval items as stage cases (public-bench-lib.ts), their scores, and the CLI over them
 * (public-bench.ts). The fixtures follow the benchmark's published record format, but every line
 * and answer in them is invented; no benchmark data is read.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  NOT_SAID,
  firstPerType,
  fromLongMemEval,
  isRight,
  normalizeDates,
  scoreBench,
  type BenchAnswer,
  type LongMemEvalItem,
} from '../public-bench-lib.js';
import { runStages, type StageCases, type StageDeps } from '../stages-run.js';
import { TRAP, bounded, offlineEnv } from './offline-run.js';

const DIR = join(import.meta.dirname, '..');

const say = (role: string, content: string) => ({ role, content });
const BRAMBLE = [
  say('user', 'I just got a hamster and named him Bramble.'),
  say('assistant', 'Bramble is a great name!'),
];
const item = (
  question_id: string,
  question_type: string,
  question: string,
  answer: string | number,
  sessions: Array<[string, LongMemEvalItem['haystack_sessions'][number]]>
): LongMemEvalItem => ({
  question_id,
  question_type,
  question,
  answer,
  question_date: '2024/03/30 (Sat) 10:15',
  haystack_dates: sessions.map(([d]) => d),
  haystack_sessions: sessions.map(([, s]) => s),
});

const RABBIT = 'You did not mention a rabbit; you mentioned a hamster named Bramble.';
const LONGMEM: LongMemEvalItem[] = [
  item('u1', 'single-session-user', 'What did I name my hamster?', 'Bramble', [
    ['2024/03/20 (Wed) 18:00', BRAMBLE],
  ]),
  item('a1', 'single-session-assistant', 'What sailboat name did you suggest?', 'Tern Again', [
    ['2024/03/21 (Thu) 09:00', [say('user', 'Name my sailboat?'), say('assistant', 'Tern Again.')]],
  ]),
  item(
    't1',
    'temporal-reasoning',
    'How many days after my first pottery class did I fire a bowl?',
    '11 days',
    [
      ['2024/03/11 (Mon) 19:00', [say('user', 'My first pottery class was tonight.')]],
      ['2024/03/22 (Fri) 19:00', [say('user', 'I fired my first bowl tonight.')]],
    ]
  ),
  item('k1', 'knowledge-update', 'How long is my commute now?', '25 minutes', [
    ['2024/03/05 (Tue) 08:00', [say('user', 'My commute is 40 minutes by bus.')]],
    ['2024/03/25 (Mon) 08:00', [say('user', 'I cycle now, so my commute is 25 minutes.')]],
  ]),
  item('m1', 'multi-session', 'How many ferns have I bought in total?', 5, [
    ['2024/03/08 (Fri) 12:00', [say('user', 'I bought two ferns.')]],
    ['2024/03/18 (Mon) 12:00', [say('user', 'I bought three more ferns.')]],
  ]),
  item('u1_abs', 'single-session-user', 'What breed is my rabbit?', RABBIT, [
    ['2024/03/20 (Wed) 18:00', BRAMBLE],
  ]),
];

const only = (f: StageCases) => ({ h: f.histories[0], c: f.cases[0], f });
const goldOf = (f: StageCases, i = 0): string | undefined => f.cases[i]?.gold(undefined as never);

describe('fromLongMemEval', () => {
  it('maps each question type, with the question as the ask and the date as the run date', () => {
    const got = LONGMEM.map(fromLongMemEval).map((f) => [only(f).c?.category, only(f).c?.ask]);
    expect(got).toEqual([
      ['single-session', 'What did I name my hamster?'],
      ['single-session', 'What sailboat name did you suggest?'],
      ['temporal', 'How many days after my first pottery class did I fire a bowl?'],
      ['knowledge-update', 'How long is my commute now?'],
      ['multi-session', 'How many ferns have I bought in total?'],
      ['abstention', 'What breed is my rabbit?'],
    ]);
    expect(LONGMEM.map((i) => fromLongMemEval(i).cases[0]?.type)).toEqual([
      'single-session-user',
      'single-session-assistant',
      'temporal-reasoning',
      'knowledge-update',
      'multi-session',
      'abstention',
    ]);
    expect(LONGMEM.map((i) => fromLongMemEval(i).runDate)).toEqual(Array(6).fill('2024-03-30'));
  });

  it('keeps user turns as caller lines, assistant turns as replies, dated back from the question', () => {
    expect(only(fromLongMemEval(LONGMEM[2] as LongMemEvalItem)).h?.sessions).toEqual([
      { daysAgo: 19, user: ['My first pottery class was tonight.'] },
      { daysAgo: 8, user: ['I fired my first bowl tonight.'] },
    ]);
    expect(only(fromLongMemEval(LONGMEM[1] as LongMemEvalItem)).h?.sessions).toEqual([
      { daysAgo: 9, user: ['Name my sailboat?'], ferni: ['Tern Again.'] },
    ]);
  });

  it('scores an _abs item by abstaining: its explanation is in no case or history', () => {
    const f = fromLongMemEval(LONGMEM[5] as LongMemEvalItem);
    expect(goldOf(f)).toBe(NOT_SAID);
    expect(JSON.stringify(f)).not.toContain('did not mention');
    expect(goldOf(fromLongMemEval(LONGMEM[4] as LongMemEvalItem))).toBe('5');
  });
});

describe('firstPerType', () => {
  it('keeps the first n questions of each benchmark type in file order, dropping files left empty', () => {
    const lme = () => LONGMEM.map(fromLongMemEval);
    const kept = firstPerType([...lme(), ...lme()], 1);
    expect(kept.flatMap((f) => f.cases.map((c) => `${c.history}:${c.type}`))).toEqual([
      'u1:single-session-user',
      'a1:single-session-assistant',
      't1:temporal-reasoning',
      'k1:knowledge-update',
      'm1:multi-session',
      'u1_abs:abstention',
    ]);
    expect(kept.map((f) => f.histories[0]?.id)).toEqual(['u1', 'a1', 't1', 'k1', 'm1', 'u1_abs']);
  });
});

const ans = (
  category: BenchAnswer['category'],
  gold: string,
  answer: string | null,
  type: string = category
): BenchAnswer => ({ category, type, gold, answer });

describe('scoring', () => {
  it('counts "I don\'t know" right on an unanswerable item, and wrong on an answerable one', () => {
    expect(isRight(ans('abstention', NOT_SAID, "I don't remember you telling me that."))).toBe(
      true
    );
    expect(isRight(ans('abstention', NOT_SAID, 'It was Denver.'))).toBe(false);
    expect(isRight(ans('single-session', 'Bramble', "I don't know, sorry."))).toBe(false);
    expect(isRight(ans('single-session', 'Bramble', 'You named him Bramble.'))).toBe(true);
    expect(isRight(ans('single-session', 'Bramble', null))).toBe(false);
  });

  it('reports overall, temporal and abstention accuracy, and false memory over specific answers', () => {
    const s = scoreBench([
      ans('temporal', '11 days', 'It was 11 days.'),
      ans('temporal', '11 days', 'It was 4 days.'),
      ans('abstention', NOT_SAID, "I wasn't told."),
      ans('abstention', NOT_SAID, 'A lop-eared one.'),
      ans('single-session', 'Bramble', "I don't remember."),
      ans('single-session', 'Bramble', null),
    ]);
    expect(s.overall).toMatchObject({ questions: 6, correct: 2 });
    expect(s.temporal).toMatchObject({ questions: 2, correct: 1, accuracy: 0.5 });
    expect(s.abstention).toMatchObject({ questions: 2, correct: 1, accuracy: 0.5 });
    expect(s.falseMemory).toEqual({ answered: 3, wrong: 2, rate: 2 / 3 });
    expect(Object.keys(s.byType)).toEqual(['temporal', 'abstention', 'single-session']);
    expect(s.byType).toMatchObject({
      temporal: { questions: 2, correct: 1 },
      abstention: { questions: 2, correct: 1 },
      'single-session': { questions: 2, correct: 0 },
    });
  });

  it.each([
    ['2 June 2023', '2023-06-02'],
    ['June 2nd, 2023', '2023-06-02'],
    ['the 2nd of June, 2023', 'the 2023-06-02'],
    ['June 2', '06-02'],
    ['two weeks and eleven days', '2 weeks and 11 days'],
    ['2023-06-02 (Friday)', '2023-06-02 (Friday)'],
  ])('normalizes dates and number words: %s', (text, want) => {
    expect(normalizeDates(text)).toBe(want);
  });

  it('scores temporal items again with dates normalized, apart from the exact-word score', () => {
    const s = scoreBench([
      ans('temporal', '2 June 2023', 'You adopted the dog on 2023-06-02 (Friday).'),
      ans('temporal', 'two weeks', 'It was 2 weeks.'),
      ans('temporal', '2 June 2023', 'On 2023-06-09.'),
      ans('single-session', '2 June 2023', 'On 2023-06-02.'),
    ]);
    expect(s.temporal).toMatchObject({ questions: 3, correct: 0 });
    expect(s.temporalDateNormalized).toMatchObject({ questions: 3, correct: 2 });
    expect(s.overall).toMatchObject({ questions: 4, correct: 0 });
  });
});

describe('through the stage runner', () => {
  it('hands every case to each arm once, and no gold reaches a written line or a prompt', async () => {
    const seen: string[] = [];
    const got: Array<[string, string]> = [];
    const deps: StageDeps = {
      model: (prompt) => {
        seen.push(prompt);
        return Promise.resolve(null);
      },
      writer: () => (_session, _turn, line) => {
        seen.push(line);
        return Promise.resolve();
      },
      recallNote: (_h, _f, ask) => {
        seen.push(ask);
        return Promise.resolve(null);
      },
      budget: 2000,
      onAnswer: (c, arm, gold) => got.push([arm, `${c.history}:${gold}`]),
    };
    await runStages(LONGMEM.map(fromLongMemEval), deps);
    expect(got).toHaveLength(3 * 6);
    expect(got.filter(([arm]) => arm === 'keyword').map(([, g]) => g)).toContain('t1:11 days');
    // Golds that no source turn says: they could only arrive by leaking.
    for (const leak of ['11 days', 'did not mention'])
      expect(seen.filter((s) => s.includes(leak))).toEqual([]);
  });
});

/** Answers from the note alone: "Bramble" when asked the hamster's name and the note holds it. */
const RECORD = `
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const load = (f) => import(pathToFileURL(process.env.MEMEVAL_DIR + '/' + f).href);
const { fromLongMemEval } = await load('public-bench-lib.ts');
const { promptKey } = await load('stages-lib.ts');
const { runStages } = await load('stages-run.ts');
const { depsOf } = await load('stage-deps.ts');
const replies = {};
const reply = (prompt) => {
  if (prompt.startsWith('You are an expert at identifying entities'))
    return JSON.stringify([{ name: 'User', type: 'person', attributes: {}, confidence: 0.9 }]);
  if (prompt.startsWith('You are extracting factual information'))
    return JSON.stringify([
      { entityName: 'User', factType: 'state', key: 'hamster', value: 'Bramble', confidence: 0.9 },
    ]);
  if (prompt.startsWith('You are Ferni'))
    return prompt.includes('name my hamster') && prompt.includes('Bramble')
      ? 'You named him Bramble.'
      : "I don't remember you telling me.";
  return 'no change';
};
const model = async (prompt) => (replies[promptKey(prompt)] = reply(prompt));
const items = JSON.parse(readFileSync(process.env.MEMEVAL_BENCH, 'utf8'));
await runStages(items.map(fromLongMemEval), depsOf(model, 2000, {}));
writeFileSync(process.env.MEMEVAL_REPLIES, JSON.stringify(replies));
process.exit();
`;

const benchLines = (stdout: string): Array<Record<string, unknown>> =>
  stdout
    .split('\n')
    .filter((l) => l.startsWith('{'))
    .map((l) => JSON.parse(l) as Record<string, unknown>);

describe('public-bench.ts', () => {
  it('scores a recorded LongMemEval run per arm, names what ran, and never touches the network', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'memeval-public-bench-'));
    const bench = join(tmp, 'longmem.json');
    const replies = join(tmp, 'replies.json');
    writeFileSync(bench, JSON.stringify([LONGMEM[0], LONGMEM[5]]));
    const env = offlineEnv({ MEMEVAL_DIR: DIR, MEMEVAL_BENCH: bench, MEMEVAL_REPLIES: replies });
    const record = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', RECORD],
      { env, ...bounded }
    );
    expect(record.status, record.stderr).toBe(0);

    const run = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '--import',
        TRAP,
        join(DIR, 'public-bench.ts'),
        '--longmemeval',
        bench,
        '--replies',
        replies,
      ],
      { env, ...bounded }
    );
    expect(run.status, run.stderr).toBe(0);
    expect(run.stderr).toContain('network tries: 0');
    expect(run.stderr).not.toContain('got no reply');
    const lines = benchLines(run.stdout);
    expect(lines.map((l) => l.arm)).toEqual(['ours', 'keyword', 'full']);
    const sha256 = createHash('sha256').update(readFileSync(bench)).digest('hex');
    for (const l of lines) {
      expect(l).toMatchObject({ file: 'longmem.json', sha256, questions: 2, model: 'recorded' });
      // The rabbit was never said, and every arm said so.
      expect(l.abstention).toMatchObject({ questions: 1, correct: 1 });
    }
    // Both baselines' notes hold the hamster line, so they answer it; nothing specific was wrong.
    expect(lines[1]).toMatchObject({
      overall: { questions: 2, correct: 2 },
      falseMemory: { answered: 1, wrong: 0, rate: 0 },
    });
    expect(lines[2]).toMatchObject({ overall: { questions: 2, correct: 2 } });
  }, 150_000);

  it('passes onAnswer into runStages: the production caller outside stages-run.ts', () => {
    const src = readFileSync(join(DIR, 'public-bench.ts'), 'utf8');
    expect(src).toMatch(/import \{[^}]*\brunStages\b[^}]*\} from '\.\/stages-run\.js'/);
    const at = src.indexOf('await runStages(');
    expect(at).toBeGreaterThan(-1);
    expect(src.slice(at, src.indexOf('\n  });', at))).toMatch(/\bonAnswer: /);
  });

  it('scores every type it keeps through onAnswer, on the stub, with no network', () => {
    // An empty score has no type: every key below can only come from answers the hook passed on.
    expect(scoreBench([]).byType).toEqual({});
    const tmp = mkdtempSync(join(tmpdir(), 'memeval-public-bench-'));
    const bench = join(tmp, 'longmem.json');
    writeFileSync(bench, JSON.stringify([...LONGMEM, ...LONGMEM, ...LONGMEM]));
    const run = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '--import',
        TRAP,
        join(DIR, 'public-bench.ts'),
        '--longmemeval',
        bench,
      ].concat(['--per-type', '2']),
      { env: offlineEnv({}), ...bounded }
    );
    expect(run.status, run.stderr).toBe(0);
    expect(run.stderr).toContain('network tries: 0');
    expect(run.stderr).toContain('stub provider');
    const lines = benchLines(run.stdout);
    expect(lines.map((l) => [l.arm, l.questions, l.model])).toEqual([
      ['ours', 12, 'stub'],
      ['keyword', 12, 'stub'],
      ['full', 12, 'stub'],
    ]);
    for (const l of lines) {
      const byType = l.byType as Record<string, { questions: number }>;
      expect(Object.keys(byType)).toEqual([
        'single-session-user',
        'single-session-assistant',
        'temporal-reasoning',
        'knowledge-update',
        'multi-session',
        'abstention',
      ]);
      expect(Object.values(byType).map((t) => t.questions)).toEqual(Array(6).fill(2));
    }
    // No replies: nothing right, and no specific answer to count as false memory.
    expect(lines[0]).toMatchObject({ overall: { correct: 0 }, falseMemory: { answered: 0 } });
  }, 150_000);

  it('refuses a flag given twice, before reading any file', () => {
    const run = spawnSync(
      process.execPath,
      ['--import', 'tsx', join(DIR, 'public-bench.ts'), '--longmemeval', 'a.json'].concat([
        '--longmemeval',
        'b.json',
      ]),
      { env: offlineEnv({}), ...bounded }
    );
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('pass --longmemeval once');
    expect(run.stdout).toBe('');
  }, 150_000);
});
