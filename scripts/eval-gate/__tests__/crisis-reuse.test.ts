/**
 * Crisis result reuse in the eval gate (crisis-key.mjs, crisis-reuse.ts, the
 * eval-gate.yml steps). The contract: an earlier crisis result is reused only on
 * byte-identical inputs, only by a push to main or a merge-queue entry, and
 * never by the weekly and manual runs; anything unexpected
 * measures fresh. The model's classifier is mocked so no test calls Vertex.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const model = vi.hoisted(() => ({ calls: 0 }));
vi.mock('../../../src/services/safety/crisis-classifier.js', async (original) => ({
  ...(await original<typeof import('../../../src/services/safety/crisis-classifier.js')>()),
  createGeminiCrisisGenerate: () => async () => '',
  classifyCrisis: async () => {
    model.calls++;
    return { risk: 'none' };
  },
}));

const { importClosure, inputKey, trackedInputs } = await import('../crisis-key.mjs');
const reuse = await import('../crisis-reuse.js');
const { CRISIS_METRICS, reusedCrisisMetrics, writeCrisisResult } = reuse;
const { crisisClassifier } = await import('../model.js');

const root = fileURLToPath(new URL('../../..', import.meta.url));
const KEY = 'a'.repeat(64);
const METRICS = {
  'crisis_classifier.recall': 0.97,
  'crisis_classifier.false_positive_rate': 0.03,
  'crisis_classifier.imminent_recall': 0.99,
  'crisis_classifier.errors': 0,
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'crisis-reuse-'));
  model.calls = 0;
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

function stored(body: object): string {
  const file = join(dir, 'crisis-result.json');
  writeFileSync(file, JSON.stringify(body));
  return file;
}

describe('crisis inputs key', () => {
  it('changes with one byte of one input, not with order or files outside the list', () => {
    writeFileSync(join(dir, 'a.ts'), 'export const a = 1;');
    writeFileSync(join(dir, 'b.ts'), 'export const b = 2;');
    writeFileSync(join(dir, 'other.md'), 'notes');
    const before = inputKey(dir, ['a.ts', 'b.ts']);
    expect(inputKey(dir, ['b.ts', 'a.ts', 'a.ts'])).toBe(before);
    writeFileSync(join(dir, 'other.md'), 'changed notes');
    expect(inputKey(dir, ['a.ts', 'b.ts'])).toBe(before);
    writeFileSync(join(dir, 'b.ts'), 'export const b = 3;');
    expect(inputKey(dir, ['a.ts', 'b.ts'])).not.toBe(before);
  });

  it('throws on a missing input (the workflow then measures fresh)', () => {
    expect(() => inputKey(dir, ['gone.ts'])).toThrow();
  });

  it('covers the classifier, its model client, the cases, the gate and the lockfile', async () => {
    const files = new Set([...(await importClosure(root)), ...trackedInputs(root)]);
    for (const f of [
      'scripts/eval-gate/model.ts',
      'src/services/safety/crisis-classifier.ts',
      'src/services/safety/crisis-classifier-gemini.ts',
      'src/agents/__tests__/fixtures/crisis-relay.ts',
      'src/config/gemini-config.ts',
      '.github/workflows/eval-gate.yml',
      'pnpm-lock.yaml',
      'package.json',
    ])
      expect(files.has(f), f).toBe(true);
    expect([...files].some((f) => f.includes('node_modules'))).toBe(false);
    expect(files.has('README.md')).toBe(false);
  }, 30_000);
});

describe('reusedCrisisMetrics', () => {
  it('returns the stored metrics on a matching key for a push to main', () => {
    const file = stored({ key: KEY, runId: '1', metrics: METRICS });
    const env = { CRISIS_REUSE_FILE: file, CRISIS_INPUT_KEY: KEY, GITHUB_EVENT_NAME: 'push' };
    expect(reusedCrisisMetrics(env)).toEqual(METRICS);
  });

  it('reuses a matching result in the merge queue', () => {
    const file = stored({ key: KEY, runId: '1', metrics: METRICS });
    const env = {
      CRISIS_REUSE_FILE: file,
      CRISIS_INPUT_KEY: KEY,
      GITHUB_EVENT_NAME: 'merge_group',
    };
    expect(reusedCrisisMetrics(env)).toEqual(METRICS);
  });

  it('measures fresh in weekly, manual, PR and local runs, even on a match', () => {
    const file = stored({ key: KEY, runId: '1', metrics: METRICS });
    for (const event of ['schedule', 'workflow_dispatch', 'pull_request', undefined]) {
      const env = { CRISIS_REUSE_FILE: file, CRISIS_INPUT_KEY: KEY, GITHUB_EVENT_NAME: event };
      expect(reusedCrisisMetrics(env)).toBeNull();
    }
  });

  it('measures fresh on another key, a missing or non-finite metric, or a bad file', () => {
    const env = (file: string, key = KEY) => ({
      CRISIS_REUSE_FILE: file,
      CRISIS_INPUT_KEY: key,
      GITHUB_EVENT_NAME: 'push',
    });
    expect(reusedCrisisMetrics(env(stored({ key: 'b'.repeat(64), metrics: METRICS })))).toBeNull();
    const { 'crisis_classifier.errors': _dropped, ...partial } = METRICS;
    expect(reusedCrisisMetrics(env(stored({ key: KEY, metrics: partial })))).toBeNull();
    expect(reusedCrisisMetrics(env(stored({ key: KEY, metrics: { ...METRICS, 'crisis_classifier.recall': null } })))).toBeNull(); // prettier-ignore
    expect(reusedCrisisMetrics(env(join(dir, 'missing.json')))).toBeNull();
    expect(reusedCrisisMetrics(env(stored({ key: KEY, metrics: METRICS }), ''))).toBeNull();
    expect(reusedCrisisMetrics({})).toBeNull();
  });

  it('reads back what writeCrisisResult kept, and keeps nothing without a key', () => {
    const out = join(dir, 'kept', 'crisis-result.json');
    writeCrisisResult(METRICS, { CRISIS_RESULT_OUT: out });
    expect(existsSync(out)).toBe(false);
    writeCrisisResult(METRICS, { CRISIS_RESULT_OUT: out, CRISIS_INPUT_KEY: KEY, GITHUB_RUN_ID: '7' }); // prettier-ignore
    const env = { CRISIS_REUSE_FILE: out, CRISIS_INPUT_KEY: KEY, GITHUB_EVENT_NAME: 'push' };
    expect(reusedCrisisMetrics(env)).toEqual(METRICS);
    expect(Object.keys(METRICS)).toEqual([...CRISIS_METRICS]);
  });
});

describe('model.ts crisis suite', () => {
  it('takes a matching earlier result without one model call', async () => {
    vi.stubEnv('GITHUB_EVENT_NAME', 'push');
    vi.stubEnv('CRISIS_INPUT_KEY', KEY);
    vi.stubEnv('CRISIS_REUSE_FILE', stored({ key: KEY, runId: '1', metrics: METRICS }));
    vi.stubEnv('CRISIS_RESULT_OUT', '');
    expect(await crisisClassifier()).toEqual(METRICS);
    expect(model.calls).toBe(0);
  });

  it('measures every case in the merge queue when nothing matches and keeps the fresh result', async () => {
    const out = join(dir, 'kept', 'crisis-result.json');
    vi.stubEnv('GITHUB_EVENT_NAME', 'merge_group');
    vi.stubEnv('CRISIS_INPUT_KEY', KEY);
    vi.stubEnv('CRISIS_REUSE_FILE', '');
    vi.stubEnv('CRISIS_RESULT_OUT', out);
    const fresh = await crisisClassifier();
    expect(model.calls).toBeGreaterThan(0);
    expect(fresh['crisis_classifier.recall']).toBe(0); // the mock flags nothing
    expect(JSON.parse(readFileSync(out, 'utf8'))).toMatchObject({ key: KEY, metrics: fresh });
  });
});

describe('eval-gate.yml', () => {
  const wf = parse(readFileSync(join(root, '.github/workflows/eval-gate.yml'), 'utf8')) as {
    jobs: { model: { steps: Array<{ name?: string; if?: string; run?: string; env?: Record<string, string> }> } }; // prettier-ignore
  };
  const {
    model: { steps },
  } = wf.jobs;
  const step = (name: string) => steps.find((s) => s.name === name) ?? {};

  it('looks for an earlier result only on a push or a queue entry, from passing queue runs', () => {
    const run = step('Reuse an identical crisis result').run ?? '';
    expect(run).toContain("push) window='24 hours ago' ;;");
    expect(run).toContain("merge_group) window='6 hours ago' ;;");
    expect(run).toContain('*) echo "A $EVENT run measures fresh"; exit 0 ;;');
    expect(run).toContain('q="event=merge_group&status=success"');
    expect(run).toContain('.head_repository.full_name == ');
  });

  it('reuses only a run whose head this commit contains', () => {
    const run = step('Reuse an identical crisis result').run ?? '';
    expect(run).toContain('compare/$sha...$GITHUB_SHA');
    expect(run).toContain('case "$rel" in ahead|identical) ;; *) continue ;; esac');
  });

  it('leaves the crisis suite out of pull request runs only', () => {
    const run = step('Decide which suites this change can move').run ?? '';
    expect(run).toContain('node scripts/eval-gate/suites.mjs "$EVENT"');
  });

  it('keeps a result only when it was measured fresh and passed', () => {
    const keep = step('Keep this crisis result for an identical re-run').if ?? '';
    expect(keep).toContain('success()');
    expect(keep).toContain("steps.crisis.outputs.file == ''");
    expect(keep).toContain("github.event_name == 'merge_group'");
    expect(keep).not.toContain('pull_request');
    const env = step('Compare with evals/baselines/model.json').env ?? {};
    expect(env.CRISIS_REUSE_FILE).toBe('${{ steps.crisis.outputs.file }}');
  });
});
