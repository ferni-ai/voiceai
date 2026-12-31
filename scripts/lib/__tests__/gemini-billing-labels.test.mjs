import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as src from '../../../src/config/gemini-billing-labels.ts';
import {
  jobFromEntry,
  labelGenAIClient,
  sanitizeLabelValue,
  scriptBillingLabels,
  withBillingLabels,
} from '../gemini-billing-labels.mjs';

describe('script billing labels', () => {
  it('names the job after the entry script, and GEMINI_BILLING_JOB wins sanitized', () => {
    expect(scriptBillingLabels({}, '/repo/scripts/first-call-eval/simulate.ts')).toEqual({
      ferni_job: 'first-call-eval-simulate',
      ferni_env: 'local',
    });
    expect(
      scriptBillingLabels({ GEMINI_BILLING_JOB: 'Nightly Sweep' }, '/repo/scripts/a.mjs')
    ).toEqual({
      ferni_job: 'nightly_sweep',
      ferni_env: 'local',
    });
    expect(scriptBillingLabels({}, '').ferni_job).toBe('unlabelled');
  });

  it('takes the env from GEMINI_BILLING_ENV (ci in the eval gate), else local', () => {
    const env = { GEMINI_BILLING_ENV: 'CI', GEMINI_BILLING_JOB: 'ci_eval_gate' };
    expect(scriptBillingLabels(env, '/repo/scripts/eval-gate/model.ts')).toEqual({
      ferni_job: 'ci_eval_gate',
      ferni_env: 'ci',
    });
    for (const e of [{}, { GEMINI_BILLING_ENV: 'CI' }, { GEMINI_BILLING_ENV: '***' }]) {
      expect(scriptBillingLabels(e, '/r/scripts/x.ts').ferni_env).toBe(
        src.geminiBillingLabels(e, '/r/scripts/x.ts').ferni_env
      );
    }
  });

  it('adds labels to a request body and keeps labels the body set', () => {
    const labels = { ferni_job: 'j', ferni_env: 'local' };
    expect(withBillingLabels({ contents: [] }, labels)).toEqual({ contents: [], labels });
    expect(withBillingLabels({ labels: { ferni_job: 'own' } }, labels).labels).toEqual({
      ferni_job: 'own',
      ferni_env: 'local',
    });
  });

  afterEach(() => vi.unstubAllEnvs());

  it('defaults to this process: GEMINI_BILLING_JOB, local', () => {
    vi.stubEnv('GEMINI_BILLING_JOB', 'unit_job');
    expect(withBillingLabels({ contents: [] })).toEqual({
      contents: [],
      labels: { ferni_job: 'unit_job', ferni_env: 'local' },
    });
  });

  it('sanitizes and names jobs exactly as the src twin does', () => {
    const values = ['Voice Eval/Judge!!', 'a'.repeat(80), '***', 'ok-name_1', 'Ünïcode'];
    for (const v of values) expect(sanitizeLabelValue(v)).toBe(src.sanitizeLabelValue(v));
    const entries = [
      '/r/scripts/voice-eval/judge.mjs',
      '/r/scripts/x.ts',
      'C:\\r\\dist\\agent.js',
      '',
      undefined,
    ];
    for (const e of entries) expect(jobFromEntry(e)).toBe(src.jobFromEntry(e));
  });
});

// A script that posts straight to a Vertex generateContent URL must label the
// body, or its spend lands in the export as unlabelled: $246 of it on 2026-12-22
// alone came from scripts like these, through a developer's gcloud token. The
// sealed eval folders are skipped: nothing outside their owners reads them.
const ROOT = join(import.meta.dirname, '..', '..', '..');
const SKIP =
  /(^|\/)(node_modules|dist|out|crisis-eval|voice-eval)(\/|$)|fixtures|heldout|held-out|blind|sealed|corpus/;
const VERTEX_GENERATE = /aiplatform\.googleapis\.com[^'"`]*:(stream)?generateContent/i;

function scriptFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (SKIP.test(relative(ROOT, path))) return [];
    if (e.isDirectory()) return scriptFiles(path);
    return /\.(m?[jt]s|py)$/.test(e.name) && !/\.test\./.test(e.name) ? [path] : [];
  });
}

describe('scripts that call Vertex directly', () => {
  it('label every generateContent body', () => {
    const unlabelled = scriptFiles(join(ROOT, 'scripts'))
      .filter((f) => VERTEX_GENERATE.test(readFileSync(f, 'utf8')))
      .filter((f) => !/withBillingLabels|scriptBillingLabels/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(ROOT, f));
    expect(unlabelled).toEqual([]);
  });

  it('finds a direct call it should flag', () => {
    const url =
      'https://aiplatform.googleapis.com/v1/projects/p/locations/global/publishers/google/models/m:generateContent';
    expect(VERTEX_GENERATE.test(`fetch(\`${url}\`)`)).toBe(true);
    expect(
      VERTEX_GENERATE.test('generativelanguage.googleapis.com/v1beta/models/m:generateContent')
    ).toBe(false);
  });
});

describe('labelGenAIClient', () => {
  it('puts labels in each SDK call config and keeps labels a call set', async () => {
    const seen = [];
    const client = {
      models: {
        generateContent: async (req) => seen.push(req),
        generateContentStream: async (req) => seen.push(req),
      },
    };
    labelGenAIClient(client, { ferni_job: 'j', ferni_env: 'local' });
    await client.models.generateContent({ model: 'm', config: { temperature: 0 } });
    await client.models.generateContentStream({
      model: 'm',
      config: { labels: { ferni_job: 'own' } },
    });
    expect(seen[0].config).toEqual({
      temperature: 0,
      labels: { ferni_job: 'j', ferni_env: 'local' },
    });
    expect(seen[1].config.labels).toEqual({ ferni_job: 'own', ferni_env: 'local' });
  });
});

// Same rule for scripts that build their own Vertex @google/genai client.
const VERTEX_SDK_CLIENT = /new GoogleGenAI\([^)]*(vertexai:\s*true|vertexGenAIOptions)/s;

describe('scripts that build a Vertex SDK client', () => {
  it('label it', () => {
    const unlabelled = scriptFiles(join(ROOT, 'scripts'))
      .filter((f) => VERTEX_SDK_CLIENT.test(readFileSync(f, 'utf8')))
      .filter((f) => !/labelGenAIClient|applyBillingLabels/.test(readFileSync(f, 'utf8')))
      .map((f) => relative(ROOT, f));
    expect(unlabelled).toEqual([]);
  });

  it('finds a client it should flag', () => {
    expect(
      VERTEX_SDK_CLIENT.test(
        "const ai = new GoogleGenAI({ vertexai: true, project, location: 'global' });"
      )
    ).toBe(true);
    expect(VERTEX_SDK_CLIENT.test('new GoogleGenAI({ apiKey })')).toBe(false);
  });
});
