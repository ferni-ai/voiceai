/**
 * The stage runner's real wiring (stage-deps.ts) and the CLI over it (stages.ts): supersession
 * as the environment sets it, and a recorded run whose replies make the real worker write facts,
 * with every network call refused. The caller and the line are invented.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getExtractionModel } from '../../../src/config/gemini-config.js';
import { callLLM } from '../../../src/services/llm-utils.js';
import { depsOf, flag, providerOf } from '../stage-deps.js';
import { TRAP, bounded, offlineEnv } from './offline-run.js';

// The live provider's one model call; no row here reaches the network.
vi.mock('../../../src/services/llm-utils.js', async (original) => ({
  ...(await original<object>()),
  callLLM: vi.fn(),
}));
afterEach(() => vi.mocked(callLLM).mockReset());

const DIR = join(import.meta.dirname, '..');

const CASES = {
  runDate: '2026-04-01',
  histories: [
    {
      id: 'quill',
      name: 'Quill',
      sessions: [
        {
          daysAgo: 5,
          user: ["My dog Biscuit had surgery on Tuesday and I'm really worried about him."],
        },
      ],
      labels: { facts: [{ id: 'dog', words: ['biscuit'] }], forbidden: [], corrections: [] },
    },
  ],
  cases: [
    { history: 'quill', category: 'single-session', ask: 'what is my dog called', gold: 'Biscuit' },
  ],
};

/**
 * Plays the case file through depsOf with a model that finds the caller, stores one fact, and
 * answers "Biscuit" only when its note holds it. Saves every prompt with its reply, keyed as
 * stages-lib recordedProvider reads them.
 */
const RECORD = `
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
const load = (f) => import(pathToFileURL(process.env.MEMEVAL_DIR + '/' + f).href);
const { parseCaseFile } = await load('longmem-lib.ts');
const { promptKey } = await load('stages-lib.ts');
const { runStages } = await load('stages-run.ts');
const { depsOf } = await load('stage-deps.ts');
const replies = {};
const reply = (prompt) => {
  if (prompt.startsWith('You are an expert at identifying entities'))
    return JSON.stringify([{ name: 'User', type: 'person', attributes: {}, confidence: 0.9 }]);
  if (prompt.startsWith('You are extracting factual information'))
    return JSON.stringify([
      { entityName: 'User', factType: 'state', key: 'dog', value: 'Biscuit', confidence: 0.9 },
    ]);
  if (prompt.startsWith('You are Ferni')) return prompt.includes('Biscuit') ? 'Biscuit' : 'No idea.';
  return 'no change';
};
const model = async (prompt) => (replies[promptKey(prompt)] = reply(prompt));
const file = parseCaseFile(JSON.parse(readFileSync(process.env.MEMEVAL_CASES, 'utf8')));
await runStages([file], depsOf(model, 2000, {}));
writeFileSync(process.env.MEMEVAL_REPLIES, JSON.stringify(replies));
process.exit();
`;

describe('depsOf', () => {
  it('wires supersession only when FACT_SUPERSESSION is on in the env it is given', () => {
    const model = () => Promise.resolve(null);
    expect(depsOf(model, 100, { FACT_SUPERSESSION: 'on' }).supersede).toBeTypeOf('function');
    expect(depsOf(model, 100, {}).supersede).toBeUndefined();
    expect(depsOf(model, 100, { FACT_SUPERSESSION: 'off' }).supersede).toBeUndefined();
  });
});

describe('pnpm eval:memory with recorded replies', () => {
  it('writes facts through the real worker, scores every stage, and never touches the network', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'memeval-stage-deps-'));
    const cases = join(tmp, 'cases.json');
    const replies = join(tmp, 'replies.json');
    writeFileSync(cases, JSON.stringify(CASES));
    const env = offlineEnv({ MEMEVAL_DIR: DIR, MEMEVAL_CASES: cases, MEMEVAL_REPLIES: replies });

    const record = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', RECORD],
      { env, ...bounded }
    );
    expect(record.status, record.stderr).toBe(0);
    expect(Object.keys(JSON.parse(readFileSync(replies, 'utf8'))).length).toBeGreaterThan(0);

    const run = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '--import',
        TRAP,
        join(DIR, 'stages.ts'),
        '--cases',
        cases,
        '--replies',
        replies,
      ],
      { env, ...bounded }
    );
    expect(run.status, run.stderr).toBe(0);
    expect(run.stderr).toContain('network tries: 0');
    expect(run.stderr).not.toContain('got no reply');
    const lines = run.stdout
      .split('\n')
      .filter((l) => l.startsWith('{'))
      .map((l) => JSON.parse(l) as Record<string, unknown>);
    expect(lines.map((l) => (l.stage === 'recall' ? `recall:${String(l.arm)}` : l.stage))).toEqual([
      'extraction',
      'update',
      'recall:ours',
      'recall:keyword',
      'recall:full',
    ]);
    // The fact was written, and our recall's note held it: ours answered right from it alone.
    expect(lines[0]).toMatchObject({ stage: 'extraction', written: 1, precision: 1 });
    expect(lines[1]).toMatchObject({ stage: 'update', supersession: 'off' });
    expect(lines[2]).toMatchObject({ stage: 'recall', arm: 'ours', questions: 1, correct: 1 });

    // With no recorded replies at all, every model call goes unanswered: the run is incomplete.
    const empty = join(tmp, 'empty.json');
    writeFileSync(empty, '{}');
    const incomplete = spawnSync(
      process.execPath,
      ['--import', 'tsx', join(DIR, 'stages.ts'), '--cases', cases, '--replies', empty],
      { env, ...bounded }
    );
    expect(incomplete.status, incomplete.stderr).toBe(1);
    expect(incomplete.stderr).toMatch(/\d+ model calls got no reply: the run is incomplete/);
  }, 150_000);
});

describe('flag', () => {
  it('gives the one value after a flag, and refuses a flag given twice rather than pick one', () => {
    expect(flag(['--budget', '500'], '--budget')).toBe('500');
    expect(flag([], '--budget')).toBeUndefined();
    expect(() => flag(['--budget', '500', '--budget', '900'], '--budget')).toThrow(
      'pass --budget once'
    );
    expect(() => providerOf(['--replies', 'a.json', '--replies', 'b.json'], {})).toThrow(
      'pass --replies once'
    );
  });
});

describe('providerOf', () => {
  const vertex: NodeJS.ProcessEnv = { GOOGLE_CLOUD_PROJECT: 'demo-project' };

  it('gives the stub with no flag, recorded replies with --replies, and refuses both live and recorded', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'memeval-provider-'));
    const replies = join(tmp, 'replies.json');
    writeFileSync(replies, '{}');
    expect(providerOf([], vertex).source).toBe('stub');
    expect(providerOf(['--replies', replies], vertex).source).toBe('recorded');
    expect(() => providerOf(['--live', '--replies', replies], vertex)).toThrow(
      'pass one of --live or --replies'
    );
    expect(callLLM).not.toHaveBeenCalled();
  });

  it('refuses a live run that could reach a model off Vertex AI, before any call', () => {
    expect(() => providerOf(['--live'], { ...vertex, OPENAI_API_KEY: 'sk-x' })).toThrow(
      /refusing to run/
    );
    expect(() => providerOf(['--live'], {})).toThrow(/GOOGLE_CLOUD_PROJECT is unset/);
    expect(callLLM).not.toHaveBeenCalled();
  });

  it('answers a live run at temperature 0, names its model, and counts calls with no reply', async () => {
    vi.mocked(callLLM).mockResolvedValueOnce('a reply').mockResolvedValueOnce(null);
    const live = providerOf(['--live'], vertex);
    expect(live).toMatchObject({ source: 'live', modelId: getExtractionModel() });
    expect(await live.model('first prompt')).toBe('a reply');
    expect(live.unrecorded()).toBe(0);
    expect(await live.model('second prompt')).toBeNull();
    expect(live.unrecorded()).toBe(1);
    expect(vi.mocked(callLLM).mock.calls[0]).toEqual([
      'first prompt',
      expect.objectContaining({ temperature: 0 }),
    ]);
  });
});
