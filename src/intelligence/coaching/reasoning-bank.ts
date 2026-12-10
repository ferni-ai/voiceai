/**
 * Personal ReasoningBank / AMARIS Strategy Memory.
 *
 * Distills BOTH successful AND failed coaching episodes into reusable
 * caller-specific StrategyMemory nodes and evolving AMARIS rubric diagnostics.
 * Learning explicitly from failed turns prevents repeating unhelpful framing,
 * premature advice, or high-load challenges.
 *
 * Gated by `REASONING_BANK_STRATEGY` (off by default; byte-identical when off).
 *
 * @module intelligence/coaching/reasoning-bank
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import type { BctArm, RubiconPhase } from './bct-bandit.js';

const log = createLogger({ module: 'reasoning-bank' });

export type StrategyOutcome = 'success' | 'failure';

export type CoachingFailureMode =
  | 'premature_advice'
  | 'high_load_challenge'
  | 'missed_ambivalence'
  | 'friction_barge_in'
  | 'low_follow_through';

export interface CoachingEpisodeTrace {
  readonly episodeId: string;
  readonly domain: string;
  readonly bctArm: BctArm;
  readonly rubiconPhase: RubiconPhase;
  readonly acousticLoad: number;
  readonly outcome: StrategyOutcome;
  readonly delayedRewardScore: number;
  readonly mitiPassed: boolean;
  readonly failureMode?: CoachingFailureMode;
  readonly effectiveMove?: string;
  readonly diagnosticNote: string;
  readonly recordedAtIso: string;
}

export interface StrategyMemoryNode {
  readonly id: string;
  readonly domain: string;
  readonly bctArm: BctArm;
  readonly rubiconPhase: RubiconPhase;
  readonly outcome: StrategyOutcome;
  readonly principle: string;
  readonly applyWhen: string | null;
  readonly avoidWhen: string | null;
  readonly failureMode: CoachingFailureMode | null;
  readonly confidence: number;
  readonly evidenceCount: number;
  readonly lastUpdatedIso: string;
}

export interface AmarisRubricDiagnostic {
  readonly failureMode: CoachingFailureMode;
  readonly occurrences: number;
  readonly recommendedCounterArm: BctArm;
  readonly lastSeenIso: string;
}

export interface ReasoningBankState {
  readonly version: 1;
  readonly strategies: readonly StrategyMemoryNode[];
  readonly successCount: number;
  readonly failureCount: number;
  readonly rubricDiagnostics: readonly AmarisRubricDiagnostic[];
}

export interface ReasoningBankUpdateResult {
  readonly active: boolean;
  readonly state: ReasoningBankState;
  readonly distilled: StrategyMemoryNode | null;
  readonly reason: 'distilled_success' | 'distilled_failure' | 'flag_off';
}

export interface StrategyRetrievalQuery {
  readonly domain: string;
  readonly rubiconPhase: RubiconPhase;
  readonly acousticLoad: number;
}

export interface RetrievedStrategies {
  readonly apply: readonly StrategyMemoryNode[];
  readonly avoid: readonly StrategyMemoryNode[];
}

const MAX_STRATEGIES = 64;

const COUNTER_ARM_BY_FAILURE: Readonly<Record<CoachingFailureMode, BctArm>> = Object.freeze({
  premature_advice: 'mi_complex_reflection',
  high_load_challenge: 'hold_ambiguity',
  missed_ambivalence: 'mi_change_talk',
  friction_barge_in: 'mi_complex_reflection',
  low_follow_through: 'micro_habit_tiny_step',
});

export function isReasoningBankStrategyOn(env: Env = process.env): boolean {
  return flagOn('REASONING_BANK_STRATEGY', env);
}

export function createEmptyReasoningBank(): ReasoningBankState {
  return {
    version: 1,
    strategies: [],
    successCount: 0,
    failureCount: 0,
    rubricDiagnostics: [],
  };
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function round4(v: number): number {
  return Math.round(v * 10_000) / 10_000;
}

function inferFailureMode(trace: CoachingEpisodeTrace): CoachingFailureMode {
  if (trace.failureMode) return trace.failureMode;
  if (!trace.mitiPassed) return 'premature_advice';
  if (trace.acousticLoad >= 0.65) return 'high_load_challenge';
  return 'low_follow_through';
}

function strategyKey(
  domain: string,
  bctArm: BctArm,
  rubiconPhase: RubiconPhase,
  outcome: StrategyOutcome
): string {
  return `${domain}|${bctArm}|${rubiconPhase}|${outcome}`;
}

function buildStrategyNode(trace: CoachingEpisodeTrace): StrategyMemoryNode {
  const id = strategyKey(trace.domain, trace.bctArm, trace.rubiconPhase, trace.outcome);
  if (trace.outcome === 'failure') {
    const mode = inferFailureMode(trace);
    const counter = COUNTER_ARM_BY_FAILURE[mode];
    const loadTag = trace.acousticLoad >= 0.65 ? 'elevated acoustic load' : 'this action phase';
    return {
      id,
      domain: trace.domain,
      bctArm: trace.bctArm,
      rubiconPhase: trace.rubiconPhase,
      outcome: 'failure',
      principle: `Avoid ${trace.bctArm} during ${trace.rubiconPhase} (${mode}); pivot to ${counter}.`,
      applyWhen: null,
      avoidWhen: `${trace.domain}:${trace.rubiconPhase}:${loadTag}`,
      failureMode: mode,
      confidence: 0.65,
      evidenceCount: 1,
      lastUpdatedIso: trace.recordedAtIso,
    };
  }

  const move = trace.effectiveMove?.trim() || trace.bctArm;
  return {
    id,
    domain: trace.domain,
    bctArm: trace.bctArm,
    rubiconPhase: trace.rubiconPhase,
    outcome: 'success',
    principle: `Reuse ${move} in ${trace.domain} during ${trace.rubiconPhase} when delayed outcomes improve.`,
    applyWhen: `${trace.domain}:${trace.rubiconPhase}`,
    avoidWhen: null,
    failureMode: null,
    confidence: round4(clamp(0.6 + Math.max(0, trace.delayedRewardScore) * 0.25, 0.5, 0.95)),
    evidenceCount: 1,
    lastUpdatedIso: trace.recordedAtIso,
  };
}

function updateRubricDiagnostics(
  current: readonly AmarisRubricDiagnostic[],
  mode: CoachingFailureMode,
  recordedAtIso: string
): readonly AmarisRubricDiagnostic[] {
  const existing = current.find((d) => d.failureMode === mode);
  if (!existing) {
    return [
      ...current,
      {
        failureMode: mode,
        occurrences: 1,
        recommendedCounterArm: COUNTER_ARM_BY_FAILURE[mode],
        lastSeenIso: recordedAtIso,
      },
    ];
  }
  return current.map((d) =>
    d.failureMode === mode
      ? { ...d, occurrences: d.occurrences + 1, lastSeenIso: recordedAtIso }
      : d
  );
}

/**
 * Distills one coaching episode (success OR failure) into ReasoningBank strategy memory
 * and updates AMARIS rubric diagnostics on failed turns.
 */
export function distillCoachingEpisode(
  state: ReasoningBankState,
  trace: CoachingEpisodeTrace,
  env: Env = process.env
): ReasoningBankUpdateResult {
  if (!isReasoningBankStrategyOn(env)) {
    return { active: false, state, distilled: null, reason: 'flag_off' };
  }

  const fresh = buildStrategyNode(trace);
  const existingIdx = state.strategies.findIndex((s) => s.id === fresh.id);

  let nextNode: StrategyMemoryNode;
  let nextStrategies: StrategyMemoryNode[];
  if (existingIdx >= 0) {
    const prev = state.strategies[existingIdx]!;
    nextNode = {
      ...fresh,
      confidence: round4(clamp(prev.confidence + (1 - prev.confidence) * 0.25, 0.1, 0.98)),
      evidenceCount: prev.evidenceCount + 1,
    };
    nextStrategies = state.strategies.map((s, idx) => (idx === existingIdx ? nextNode : s));
  } else {
    nextNode = fresh;
    nextStrategies = [...state.strategies, nextNode].slice(-MAX_STRATEGIES);
  }

  const nextDiagnostics =
    trace.outcome === 'failure' && nextNode.failureMode
      ? updateRubricDiagnostics(state.rubricDiagnostics, nextNode.failureMode, trace.recordedAtIso)
      : state.rubricDiagnostics;

  const nextState: ReasoningBankState = {
    version: 1,
    strategies: nextStrategies,
    successCount: state.successCount + (trace.outcome === 'success' ? 1 : 0),
    failureCount: state.failureCount + (trace.outcome === 'failure' ? 1 : 0),
    rubricDiagnostics: nextDiagnostics,
  };

  log.info(
    {
      outcome: trace.outcome,
      bctArm: trace.bctArm,
      rubiconPhase: trace.rubiconPhase,
      failureMode: nextNode.failureMode ?? 'none',
      strategyCount: nextState.strategies.length,
      successCount: nextState.successCount,
      failureCount: nextState.failureCount,
    },
    'Distilled coaching episode into ReasoningBank'
  );

  return {
    active: true,
    state: nextState,
    distilled: nextNode,
    reason: trace.outcome === 'success' ? 'distilled_success' : 'distilled_failure',
  };
}

/** Retrieves top positive ("apply") and failure-derived cautionary ("avoid") strategies. */
export function retrieveRelevantStrategies(
  state: ReasoningBankState,
  query: StrategyRetrievalQuery,
  maxItems = 3
): RetrievedStrategies {
  const score = (node: StrategyMemoryNode): number => {
    let s = node.confidence;
    if (node.domain === query.domain) s += 0.5;
    if (node.rubiconPhase === query.rubiconPhase) s += 0.35;
    if (query.acousticLoad >= 0.65 && node.failureMode === 'high_load_challenge') s += 0.4;
    return s;
  };

  const apply = state.strategies
    .filter((n) => n.outcome === 'success')
    .sort((a, b) => score(b) - score(a))
    .slice(0, maxItems);

  const avoid = state.strategies
    .filter((n) => n.outcome === 'failure')
    .sort((a, b) => score(b) - score(a))
    .slice(0, maxItems);

  return { apply, avoid };
}
