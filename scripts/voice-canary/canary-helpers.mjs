// Shared zero-PII schema, trace-context, timing, and fixture helpers for the voice canary probe.
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { verifyFixtureManifest } from './fixtures/generate-fixtures.mjs';

export const EXIT_CODES = Object.freeze({ PASS: 0, SLO_FAIL: 1, INFRA_ERROR: 2 });

export const ALLOWED_ENVS = new Set(['dev', 'staging', 'prod']);
export const ALLOWED_INFRA_CODES = new Set([
  'MISSING_ENV',
  'INVALID_ENV',
  'FIXTURE_INTEGRITY_ERROR',
  'CONNECT_AUTH_ERROR',
  'DISPATCH_ERROR',
  'TRANSPORT_ERROR',
  'CLEANUP_ERROR',
]);

const HERE = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_TARGETS_PATH = join(HERE, '../../evals/baselines/voice-canary-targets.json');
export const DEFAULT_FIXTURES_DIR = join(HERE, 'fixtures');

export const loadCanaryTargets = (p = DEFAULT_TARGETS_PATH) =>
  JSON.parse(readFileSync(p, 'utf8')).thresholds;

export function generateTraceContext() {
  const traceId = randomBytes(16).toString('hex');
  const spanId = randomBytes(8).toString('hex');
  return { traceId, spanId, traceparent: `00-${traceId}-${spanId}-01` };
}

export function concatInt16(chunks) {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Int16Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

export function pushUnique(arr, code) {
  if (!arr.includes(code)) arr.push(code);
}

export async function waitFor(predicate, timeoutMs, clock, sleep, pollMs) {
  const deadline = clock() + Math.max(0, timeoutMs);
  while (!predicate()) {
    const remaining = deadline - clock();
    if (remaining <= 0) return false;
    await sleep(Math.min(pollMs, remaining));
  }
  return true;
}

export function buildReport(s) {
  const exitCode = s.infraErrorCode
    ? EXIT_CODES.INFRA_ERROR
    : s.failCodes.length > 0
      ? EXIT_CODES.SLO_FAIL
      : EXIT_CODES.PASS;
  return {
    schemaVersion: 1,
    traceId: s.traceId,
    traceparent: s.traceparent,
    env: s.env,
    identity: s.identity,
    timestamp: new Date().toISOString(),
    passed: exitCode === EXIT_CODES.PASS,
    exitCode,
    failCodes: s.failCodes,
    infraErrorCode: s.infraErrorCode,
    totalDurationMs: Math.round(Math.max(0, s.totalDurationMs)),
    stages: s.stages,
    clarity: s.clarity,
    thresholds: s.thresholds,
  };
}

export function loadFixturesOrError(options) {
  if (options.fixtures) return { fixtures: options.fixtures, error: null };
  try {
    const v = verifyFixtureManifest(options.fixturesDir ?? DEFAULT_FIXTURES_DIR);
    if (!v.ok || !v.fixtures.turn1 || !v.fixtures.barge_in) {
      return { fixtures: null, error: 'FIXTURE_INTEGRITY_ERROR' };
    }
    return {
      fixtures: { turn1: v.fixtures.turn1.buffer, bargeIn: v.fixtures.barge_in.buffer },
      error: null,
    };
  } catch {
    return { fixtures: null, error: 'FIXTURE_INTEGRITY_ERROR' };
  }
}

export function parseCliArgs(argv) {
  let env = process.env.CANARY_ENV || 'dev';
  let targetsPath = DEFAULT_TARGETS_PATH;
  let outPath = '';
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--env' && argv[i + 1]) env = argv[++i];
    else if (argv[i] === '--targets' && argv[i + 1]) targetsPath = argv[++i];
    else if (argv[i] === '--out' && argv[i + 1]) outPath = argv[++i];
  }
  return { env, targetsPath, outPath };
}
