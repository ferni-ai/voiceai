/**
 * Continuous Production Eval Flywheel (`ferni_events.eval_results`).
 *
 * Samples live completed voice turns (`TurnReceipt`) deterministically and emits
 * zero-PII online quality scores (`live_g2g_slo_pass`, `live_ttft_slo_pass`,
 * `live_kv_cache_hit_rate`, `live_turn_quality_score`) into `ferni_events.eval_results`
 * so `bq-eval-drift.ts` can detect 7-day rolling regressions in production.
 *
 * Off by default unless `LIVE_TURN_EVAL_FLYWHEEL` and `BQ_EVENTS` are both on.
 * Never throws, never blocks the voice turn, and never inspects or logs user words.
 *
 * @module agents/shared/live-turn-eval-flywheel
 */
import { flagOn, type Env } from '../../config/env-flag.js';
import { LIVE_EVAL_RUN_PREFIX } from '../../services/analytics/bq-eval-drift.js';
import { emitEvent, type BqRow } from '../../services/analytics/bq-events.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { TurnReceipt } from './turn-receipt.js';

const log = createLogger({ module: 'live-turn-eval-flywheel' });

const DEFAULT_SAMPLE_RATE = 0.1;
const G2G_SLO_MS = 1200;
const TTFT_SLO_MS = 600;
const LIVE_SCENARIO = 'live_voice_turn';

type LiveEvalMetricName =
  'live_g2g_slo_pass' | 'live_ttft_slo_pass' | 'live_kv_cache_hit_rate' | 'live_turn_quality_score';

interface LiveTurnEvalScores {
  readonly live_g2g_slo_pass?: number;
  readonly live_ttft_slo_pass?: number;
  readonly live_kv_cache_hit_rate?: number;
  readonly live_turn_quality_score: number;
}

const liveTurnEvalEnabled = (env: Env = process.env): boolean =>
  flagOn('LIVE_TURN_EVAL_FLYWHEEL', env);

/** Deterministic FNV-1a 32-bit hash in `[0, 1)` so sampling is reproducible without PII. */
function fnv1aUnit(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) / 0x1_0000_0000;
}

function resolveLiveEvalSampleRate(env: Env = process.env): number {
  const raw = env.LIVE_TURN_EVAL_SAMPLE_RATE?.trim();
  if (!raw) return DEFAULT_SAMPLE_RATE;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return DEFAULT_SAMPLE_RATE;
  return Math.max(0, Math.min(1, parsed));
}

function shouldSampleLiveTurn(sessionId: string, turn: number, sampleRate: number): boolean {
  if (sampleRate <= 0) return false;
  if (sampleRate >= 1) return true;
  return fnv1aUnit(`${sessionId}:${turn}`) < sampleRate;
}

const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;
const isFiniteNonNegative = (n: number | null | undefined): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0;

const sloPass = (ms: number | null | undefined, limit: number): number | undefined =>
  isFiniteNonNegative(ms) ? (ms <= limit ? 1 : 0) : undefined;

function kvCacheHitRate(tokens: TurnReceipt['tokens']): number | undefined {
  const prompt = tokens?.prompt;
  const cached = tokens?.promptCached;
  if (typeof prompt !== 'number' || prompt <= 0) return undefined;
  if (typeof cached !== 'number' || !Number.isFinite(cached)) return undefined;
  return round4(Math.max(0, Math.min(1, cached / prompt)));
}

function scoreLiveTurnReceipt(receipt: TurnReceipt): LiveTurnEvalScores {
  const firstAudio = receipt.audio.firstAnyAudioMs ?? receipt.timing.firstAudioMs;
  const g2gPass = sloPass(firstAudio, G2G_SLO_MS);
  const ttftPass = sloPass(receipt.timing.llmTtftMs, TTFT_SLO_MS);
  const cacheHitRate = kvCacheHitRate(receipt.tokens);

  // Composite turn-quality rubric (0..1):
  // - 0.35 reply delivered cleanly (non-empty, not unrecorded, not repeated)
  // - 0.25 no tool errors on the turn
  // - 0.20 glass-to-glass SLO adherence (neutral 0.5 when timing absent)
  // - 0.10 TTFT SLO adherence (neutral 0.5 when timing absent)
  // - 0.10 uninterrupted delivery
  const { chars, unrecorded, repeatsPrevious, interrupted } = receipt.reply;
  const cleanDelivery = chars > 0 && !unrecorded && !repeatsPrevious ? 1 : 0;
  const cleanTools = receipt.tools.errors === 0 ? 1 : 0;
  const quality = round4(
    0.35 * cleanDelivery +
      0.25 * cleanTools +
      0.2 * (g2gPass ?? 0.5) +
      0.1 * (ttftPass ?? 0.5) +
      0.1 * (interrupted ? 0 : 1)
  );

  const scores: {
    live_g2g_slo_pass?: number;
    live_ttft_slo_pass?: number;
    live_kv_cache_hit_rate?: number;
    live_turn_quality_score: number;
  } = { live_turn_quality_score: quality };
  if (g2gPass !== undefined) scores.live_g2g_slo_pass = g2gPass;
  if (ttftPass !== undefined) scores.live_ttft_slo_pass = ttftPass;
  if (cacheHitRate !== undefined) scores.live_kv_cache_hit_rate = cacheHitRate;
  return scores;
}

const UNKNOWN_BUILD = '000000';

/**
 * One run per UTC day and build. It carries no session part, so rows from one call can't be
 * grouped apart from the rest of the day (eval_results is not in the account erase). The run id
 * format is `live-YYYYMMDD-<6 hex>` (bq-fields), so the build's first 6 hex chars fill the tail.
 */
function buildLiveRunId(now: Date, agentVersion: string | null): string {
  const day = now.toISOString().slice(0, 10).replace(/-/g, '');
  const build = /^[0-9a-f]{6}/i.exec(agentVersion ?? '')?.[0].toLowerCase() ?? UNKNOWN_BUILD;
  return `${LIVE_EVAL_RUN_PREFIX}${day}-${build}`;
}

function liveTurnEvalRows(receipt: TurnReceipt, now: Date): Array<BqRow<'eval_results'>> {
  const scores = scoreLiveTurnReceipt(receipt);
  const agentVersion = receipt.commit ?? null;
  const runId = buildLiveRunId(now, agentVersion);
  const scenario = receipt.personaId ?? LIVE_SCENARIO;
  const arm = receipt.latencyArm ?? 'live';
  const flags = receipt.flags ? Object.keys(receipt.flags) : [];

  const entries = Object.entries(scores) as Array<[LiveEvalMetricName, number]>;
  return entries.map(([metric, value]) => ({
    run_id: runId,
    scenario,
    arm,
    agent_version: agentVersion,
    metric,
    value,
    flags,
  }));
}

/**
 * Samples and queues zero-PII live turn eval rows into `ferni_events.eval_results`.
 * Returns the number of rows queued (0 when flag off, not sampled, or BQ_EVENTS off).
 */
export function emitLiveTurnEval(
  receipt: TurnReceipt,
  env: Env = process.env,
  now: Date = new Date()
): number {
  try {
    if (!liveTurnEvalEnabled(env)) return 0;
    const rate = resolveLiveEvalSampleRate(env);
    if (!shouldSampleLiveTurn(receipt.sessionId, receipt.turn, rate)) return 0;
    let queued = 0;
    for (const row of liveTurnEvalRows(receipt, now)) {
      if (emitEvent('eval_results', row, {}, env)) queued += 1;
    }
    return queued;
  } catch (error) {
    log.warn(
      { errorName: (error as Error)?.name ?? 'unknown' },
      'live eval_results row not queued'
    );
    return 0;
  }
}
