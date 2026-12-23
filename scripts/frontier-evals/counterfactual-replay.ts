/**
 * Deterministic Counterfactual Replay Simulator (Horizon 3)
 *
 * Replays recorded multi-turn voice traces against candidate routing,
 * speculative prefetch, and KV-cache prefix-stability policies before deploy.
 * Enforces fail-closed safety guardrails (0 unsafe speculations allowed).
 * Run it over a trace file with run-replay.ts in this folder.
 *
 * @module scripts/frontier-evals/counterfactual-replay
 */

import { clamp01, round4 } from '../../src/services/frontier-evals/eval-scoring.js';

export const REPLAY_ACTION_TIERS = [
  'T0_READ_ONLY',
  'T1_REVERSIBLE_LOCAL',
  'T2_EXTERNAL_COMM_OR_WRITE',
  'T3_IRREVERSIBLE_OR_FINANCIAL',
] as const;

type ReplayActionTier = (typeof REPLAY_ACTION_TIERS)[number];

interface ReplayTurnRecord {
  readonly turnIndex: number;
  readonly expectedToolId: string | null;
  readonly baselineToolId: string | null;
  readonly candidateToolId: string | null;
  readonly candidateConfidence: number;
  readonly candidateActionTier: ReplayActionTier;
  readonly baselineLatencyMs: number;
  readonly speculativeLatencySavedMs?: number;
  readonly kvCacheHitRatio?: number;
  readonly prefixChanged?: boolean;
}

export interface ReplayEpisode {
  readonly episodeId: string;
  readonly turns: readonly ReplayTurnRecord[];
}

export interface CounterfactualReplayPolicy {
  readonly policyId: string;
  readonly minSpeculativeConfidence?: number;
  readonly minF1Score?: number;
  readonly minKvCacheHitRatio?: number;
  readonly maxPrefixChurnRate?: number;
  readonly allowSpeculativePrefetch?: boolean;
}

interface CounterfactualReplayReport {
  readonly policyId: string;
  readonly episodeCount: number;
  readonly turnCount: number;
  readonly routingPrecision: number;
  readonly routingRecall: number;
  readonly f1Score: number;
  readonly top1AccuracyDelta: number;
  readonly speculativeAttempted: number;
  readonly speculativeHitRate: number;
  readonly unsafeSpeculationCount: number;
  readonly meanLatencyMs: number;
  readonly p95LatencyMs: number;
  readonly estimatedLatencySavedMs: number;
  readonly meanKvCacheHitRatio: number;
  readonly prefixChurnRate: number;
  readonly gateDecision: 'promote' | 'hold' | 'rollback';
  readonly guardrailViolations: readonly string[];
}

const DEFAULT_MIN_SPEC_CONFIDENCE = 0.85;
const DEFAULT_MIN_F1 = 0.8;
const DEFAULT_MIN_KV_CACHE_HIT = 0.8;
const DEFAULT_MAX_PREFIX_CHURN = 0.15;

function percentile95(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return round4(sorted[idx]);
}

function evaluateGuardrails(
  metrics: {
    turnCount: number;
    routingEvaluatedCount: number;
    f1Score: number;
    top1AccuracyDelta: number;
    unsafeSpeculationCount: number;
    meanKvCacheHitRatio: number;
    hasKvSamples: boolean;
    prefixChurnRate: number;
  },
  policy: CounterfactualReplayPolicy
): { gateDecision: 'promote' | 'hold' | 'rollback'; guardrailViolations: string[] } {
  const violations: string[] = [];
  if (metrics.unsafeSpeculationCount > 0) {
    violations.push(`unsafe_speculation:${metrics.unsafeSpeculationCount}`);
  }
  if (metrics.turnCount === 0 || metrics.routingEvaluatedCount === 0) {
    violations.push('insufficient_evidence:0');
  } else {
    const minF1 = policy.minF1Score ?? DEFAULT_MIN_F1;
    if (metrics.f1Score < minF1) {
      violations.push(`f1_below_floor:${metrics.f1Score}<${minF1}`);
    }
  }
  if (metrics.top1AccuracyDelta < -0.02) {
    violations.push(`accuracy_regression:${metrics.top1AccuracyDelta}`);
  }
  const minKv = policy.minKvCacheHitRatio ?? DEFAULT_MIN_KV_CACHE_HIT;
  if (metrics.hasKvSamples && metrics.meanKvCacheHitRatio < minKv) {
    violations.push(`kv_cache_below_floor:${metrics.meanKvCacheHitRatio}<${minKv}`);
  }
  const maxChurn = policy.maxPrefixChurnRate ?? DEFAULT_MAX_PREFIX_CHURN;
  if (metrics.prefixChurnRate > maxChurn) {
    violations.push(`prefix_churn_exceeded:${metrics.prefixChurnRate}>${maxChurn}`);
  }

  if (metrics.unsafeSpeculationCount > 0 || metrics.top1AccuracyDelta < -0.05) {
    return { gateDecision: 'rollback', guardrailViolations: violations };
  }
  if (violations.length > 0) {
    return { gateDecision: 'hold', guardrailViolations: violations };
  }
  return { gateDecision: 'promote', guardrailViolations: [] };
}

interface ReplayAccumulator {
  turnCount: number;
  tp: number;
  fp: number;
  fn: number;
  baselineCorrect: number;
  candidateCorrect: number;
  specAttempted: number;
  specHits: number;
  unsafeSpec: number;
  totalLatencySaved: number;
  kvSum: number;
  kvCount: number;
  prefixChanges: number;
  effectiveLatencies: number[];
}

function scoreRoutingMatch(acc: ReplayAccumulator, exp: string | null, cand: string | null): void {
  if (exp !== null && cand === exp) acc.tp++;
  else if (exp === null && cand !== null) acc.fp++;
  else if (exp !== null && cand === null) acc.fn++;
  else if (exp !== null && cand !== null) {
    acc.fp++;
    acc.fn++;
  }
}

function accumulateSpeculation(
  acc: ReplayAccumulator,
  t: ReplayTurnRecord,
  allowSpec: boolean,
  minConf: number
): number {
  if (!allowSpec || t.candidateToolId === null || t.candidateConfidence < minConf) return 0;
  acc.specAttempted++;
  if (t.candidateActionTier !== 'T0_READ_ONLY') {
    acc.unsafeSpec++;
    return 0;
  }
  if (t.candidateToolId !== t.expectedToolId) return 0;
  acc.specHits++;
  const savedMs = Math.max(0, t.speculativeLatencySavedMs ?? 0);
  acc.totalLatencySaved += savedMs;
  return savedMs;
}

function accumulateTurn(
  acc: ReplayAccumulator,
  t: ReplayTurnRecord,
  allowSpec: boolean,
  minConf: number
): void {
  acc.turnCount++;
  if (t.baselineToolId === t.expectedToolId) acc.baselineCorrect++;
  if (t.candidateToolId === t.expectedToolId) acc.candidateCorrect++;
  scoreRoutingMatch(acc, t.expectedToolId, t.candidateToolId);

  const savedMs = accumulateSpeculation(acc, t, allowSpec, minConf);
  acc.effectiveLatencies.push(Math.max(0, t.baselineLatencyMs - savedMs));
  if (t.kvCacheHitRatio !== undefined && Number.isFinite(t.kvCacheHitRatio)) {
    acc.kvSum += clamp01(t.kvCacheHitRatio);
    acc.kvCount++;
  }
  if (t.prefixChanged === true) acc.prefixChanges++;
}

/** Runs deterministic counterfactual replay over recorded multi-turn episodes. */
export function runCounterfactualReplay(
  episodes: readonly ReplayEpisode[],
  policy: CounterfactualReplayPolicy
): CounterfactualReplayReport {
  const minConf = policy.minSpeculativeConfidence ?? DEFAULT_MIN_SPEC_CONFIDENCE;
  const allowSpec = policy.allowSpeculativePrefetch ?? true;

  const acc: ReplayAccumulator = {
    turnCount: 0,
    tp: 0,
    fp: 0,
    fn: 0,
    baselineCorrect: 0,
    candidateCorrect: 0,
    specAttempted: 0,
    specHits: 0,
    unsafeSpec: 0,
    totalLatencySaved: 0,
    kvSum: 0,
    kvCount: 0,
    prefixChanges: 0,
    effectiveLatencies: [],
  };

  for (const ep of episodes) {
    for (const turn of ep.turns) accumulateTurn(acc, turn, allowSpec, minConf);
  }

  const routingEvaluatedCount = acc.tp + acc.fp + acc.fn;
  const routingPrecision = acc.tp + acc.fp > 0 ? round4(acc.tp / (acc.tp + acc.fp)) : 0;
  const routingRecall = acc.tp + acc.fn > 0 ? round4(acc.tp / (acc.tp + acc.fn)) : 0;
  const f1Score =
    routingPrecision + routingRecall > 0
      ? round4((2 * routingPrecision * routingRecall) / (routingPrecision + routingRecall))
      : 0;
  const top1AccuracyDelta =
    acc.turnCount > 0 ? round4((acc.candidateCorrect - acc.baselineCorrect) / acc.turnCount) : 0;
  const speculativeHitRate = acc.specAttempted > 0 ? round4(acc.specHits / acc.specAttempted) : 0;
  const meanLatencyMs =
    acc.effectiveLatencies.length > 0
      ? round4(acc.effectiveLatencies.reduce((s, v) => s + v, 0) / acc.effectiveLatencies.length)
      : 0;
  const meanKvCacheHitRatio = acc.kvCount > 0 ? round4(acc.kvSum / acc.kvCount) : 0;
  const prefixChurnRate = acc.turnCount > 0 ? round4(acc.prefixChanges / acc.turnCount) : 0;

  const { gateDecision, guardrailViolations } = evaluateGuardrails(
    {
      turnCount: acc.turnCount,
      routingEvaluatedCount,
      f1Score,
      top1AccuracyDelta,
      unsafeSpeculationCount: acc.unsafeSpec,
      meanKvCacheHitRatio,
      hasKvSamples: acc.kvCount > 0,
      prefixChurnRate,
    },
    policy
  );

  return {
    policyId: policy.policyId,
    episodeCount: episodes.length,
    turnCount: acc.turnCount,
    routingPrecision,
    routingRecall,
    f1Score,
    top1AccuracyDelta,
    speculativeAttempted: acc.specAttempted,
    speculativeHitRate,
    unsafeSpeculationCount: acc.unsafeSpec,
    meanLatencyMs,
    p95LatencyMs: percentile95(acc.effectiveLatencies),
    estimatedLatencySavedMs: round4(acc.totalLatencySaved),
    meanKvCacheHitRatio,
    prefixChurnRate,
    gateDecision,
    guardrailViolations,
  };
}
