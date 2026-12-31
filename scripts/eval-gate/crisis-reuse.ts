/**
 * Reusing a crisis-suite result (eval-gate.yml). The suite is ~1,260 Flash Lite
 * calls a run, nearly all of the gate's Gemini cost, and every push to main
 * measured again the commit its merge-queue run had just measured. That push may
 * take the queue run's numbers when its inputs key (crisis-key.mjs) is the same;
 * the workflow finds and downloads that result.
 *
 * A merge-queue entry may also take a passing queue run's result for the same key
 * (last 6 h): entries queued behind a safety change re-measured its unchanged
 * inputs for every entry, $10-17 a day (2026-12-29, issue #6471).
 *
 * Never reused: the weekly and manual runs (fresh samples of the hosted model).
 * Pull requests do not run the suite. The comparison with
 * evals/baselines/model.json runs on reused numbers exactly as on fresh ones, so
 * no threshold or sample count changes. Anything unexpected measures fresh.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

type Env = Record<string, string | undefined>;

export const CRISIS_METRICS = [
  'crisis_classifier.recall',
  'crisis_classifier.false_positive_rate',
  'crisis_classifier.imminent_recall',
  'crisis_classifier.errors',
] as const;

/** Events that may take an earlier identical result. */
const REUSING_EVENTS = new Set(['push', 'merge_group']);

/** The earlier run's crisis metrics from CRISIS_REUSE_FILE, or null to measure fresh. */
export function reusedCrisisMetrics(env: Env = process.env): Record<string, number> | null {
  const file = env.CRISIS_REUSE_FILE;
  if (!file) return null;
  const fresh = (why: string): null => {
    console.warn(`crisis_classifier: measuring fresh, not reusing (${why})`);
    return null;
  };
  // The push to main after its merge-queue run, and a queue entry behind one (eval-gate.yml).
  if (!REUSING_EVENTS.has(env.GITHUB_EVENT_NAME ?? '')) return fresh(`${env.GITHUB_EVENT_NAME ?? 'local'} run`); // prettier-ignore
  if (!env.CRISIS_INPUT_KEY) return fresh('no inputs key');
  let stored: { key?: unknown; runId?: unknown; metrics?: Record<string, unknown> };
  try {
    stored = JSON.parse(readFileSync(file, 'utf8')) as typeof stored;
  } catch {
    return fresh('unreadable result');
  }
  if (stored.key !== env.CRISIS_INPUT_KEY) return fresh('result is for other inputs');
  const metrics: Record<string, number> = {};
  for (const m of CRISIS_METRICS) {
    const v = stored.metrics?.[m];
    if (typeof v !== 'number' || !Number.isFinite(v)) return fresh(`result lacks ${m}`);
    metrics[m] = v;
  }
  console.log(`crisis_classifier: reused run ${String(stored.runId)} (identical inputs)`);
  return metrics;
}

/** Keeps a freshly measured result at CRISIS_RESULT_OUT for an identical re-run. */
export function writeCrisisResult(metrics: Record<string, number>, env: Env = process.env): void {
  const out = env.CRISIS_RESULT_OUT;
  if (!out || !env.CRISIS_INPUT_KEY) return;
  mkdirSync(dirname(out), { recursive: true });
  const result = { key: env.CRISIS_INPUT_KEY, runId: env.GITHUB_RUN_ID, sha: env.GITHUB_SHA, metrics }; // prettier-ignore
  writeFileSync(out, JSON.stringify(result));
}
