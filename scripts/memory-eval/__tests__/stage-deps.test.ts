/**
 * The stage runner's real wiring (stage-deps.ts) and the CLI over it (stages.ts): supersession
 * as the environment sets it, and a recorded run whose replies make the real worker write facts,
 * with every network call refused. The caller and the line are invented.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { depsOf } from '../stage-deps.js';

const DIR = join(import.meta.dirname, '..');
// spawnSync blocks the worker, so vitest's own timeout can't stop a hung CLI: SIGKILL at 60 s.
const bounded = { timeout: 60_000, killSignal: 'SIGKILL', encoding: 'utf8' } as const;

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

/**
 * Refuses every network connection and lookup, and says on exit how many were tried. A connect to
 * a local socket file (tsx's own IPC between its processes) is not the network and goes through.
 */
const TRAP = `data:text/javascript,${encodeURIComponent(`
import net from 'node:net';
import dns from 'node:dns';
let tries = 0;
const refuse = () => { tries += 1; throw new Error('no network in an offline run'); };
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const path = typeof first === 'string' && Number.isNaN(Number(first)) ? first : first?.path;
  return path ? connect.apply(this, args) : refuse();
};
dns.lookup = refuse;
dns.promises.lookup = refuse;
process.on('exit', () => process.stderr.write('network tries: ' + tries + '\\n'));
`)}`;

/** The environment of a run with no model credentials and supersession unset. */
function offlineEnv(over: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...over };
  for (const key of [
    'OPENAI_API_KEY',
    'GOOGLE_CLOUD_PROJECT',
    'USE_VERTEX_AI',
    'FACT_SUPERSESSION',
  ])
    delete env[key];
  return env;
}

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
    expect(run.stderr).not.toContain('no recorded reply');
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
  }, 150_000);
});
