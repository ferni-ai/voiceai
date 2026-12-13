/**
 * Ontology-Backed Coaching State Tracker (CST) (PR 5.2).
 *
 * Tracks live coaching/conversational state (`stage`, `momentum`, `receptivity`,
 * `resistance`, `hedging`, `voiceTextMismatch`, strategy loop tracking) and emits
 * concise, structured director/coach guidance hints.
 *
 * Enforces fail-closed safety suppression under crisis or minor-hold signals,
 * strict `COACHING_STATE_TRACKER` flag gating, and zero-PII structured logging.
 *
 * @module intelligence/reasoning/coaching-state-tracker
 */

import type { Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';
import {
  selectCoachingHint,
  type CoachingGuidanceHint,
  type CoachingGuidanceHintCode,
} from './coaching-hints.js';
import {
  clamp01,
  clampUnit,
  coachingStateTrackerEnabled,
  round4,
  type ReasoningGuidanceNote,
  type ReasoningSafetyContext,
} from './types.js';

export type { CoachingGuidanceHint, CoachingGuidanceHintCode };

const log = createLogger({ module: 'reasoning-cst' });

export type CoachingStage =
  | 'opening'
  | 'exploring'
  | 'clarifying'
  | 'planning'
  | 'executing'
  | 'stalled'
  | 'reflecting'
  | 'holding_space';

export interface CoachingState {
  readonly sessionId: string;
  readonly stage: CoachingStage;
  readonly momentum: number;
  readonly receptivity: number;
  readonly resistance: number;
  readonly hedging: number;
  readonly voiceTextMismatch: number;
  readonly distressLevel: number;
  readonly turnCount: number;
  readonly turnsSinceLastQuestion: number;
  readonly offeredStrategies: readonly string[];
  readonly repeatedStrategyCount: number;
  readonly lastHint: CoachingGuidanceHintCode | null;
  readonly safetySuppressed: boolean;
}

export interface CoachingTurnSignals {
  readonly voiceTextMismatch?: {
    readonly hasMismatch: boolean;
    readonly confidence: number;
    readonly type?: string;
  };
  readonly hedging?: {
    readonly elevated: boolean;
    readonly hedgingDensity?: number;
    readonly confidence: number;
  };
  readonly resistance?: { readonly overallDefensiveness: number; readonly readiness?: number };
  readonly callerOpenness?: number;
  readonly distressLevel?: number;
  readonly offeredStrategyId?: string;
  readonly assistantAskedQuestion?: boolean;
  readonly safety?: ReasoningSafetyContext;
}

/** Creates a fresh, neutral coaching state for a live call session. */
export function createInitialCoachingState(sessionId: string): CoachingState {
  return {
    sessionId,
    stage: 'opening',
    momentum: 0,
    receptivity: 0.65,
    resistance: 0.1,
    hedging: 0.1,
    voiceTextMismatch: 0,
    distressLevel: 0,
    turnCount: 0,
    turnsSinceLastQuestion: 4,
    offeredStrategies: [],
    repeatedStrategyCount: 0,
    lastHint: null,
    safetySuppressed: false,
  };
}

function nextStage(
  prev: CoachingStage,
  safetySuppressed: boolean,
  distress: number,
  resistance: number,
  momentum: number,
  receptivity: number,
  repeatedStrategyCount: number,
  turnCount: number
): CoachingStage {
  if (safetySuppressed || distress >= 0.7) return 'holding_space';
  if (resistance >= 0.65 || repeatedStrategyCount >= 2 || momentum <= -0.35) return 'stalled';
  if (momentum >= 0.5 && receptivity >= 0.6) return 'executing';
  if (momentum >= 0.25 && receptivity >= 0.55) return 'planning';
  if (turnCount <= 1) return 'opening';
  return prev === 'opening' ? 'exploring' : 'clarifying';
}

/** Pure functional CST state update; returns input state unchanged when flag is off. */
export function updateCoachingState(
  state: CoachingState,
  signals: CoachingTurnSignals,
  env: Env = process.env
): CoachingState {
  if (!coachingStateTrackerEnabled(env)) return state;

  const safetySuppressed = Boolean(signals.safety?.crisisActive || signals.safety?.minorHoldActive);
  const distress = clamp01(
    Math.max(signals.distressLevel ?? 0, signals.safety?.distressLevel ?? 0)
  );
  const mismatch = signals.voiceTextMismatch?.hasMismatch
    ? clamp01(signals.voiceTextMismatch.confidence)
    : round4(state.voiceTextMismatch * 0.5);
  const hedging = signals.hedging?.elevated
    ? clamp01(Math.max(signals.hedging.confidence, (signals.hedging.hedgingDensity ?? 0) / 15))
    : round4(state.hedging * 0.6);
  const resistance =
    signals.resistance !== undefined
      ? clamp01(signals.resistance.overallDefensiveness)
      : round4(state.resistance * 0.7);
  const openness = signals.callerOpenness !== undefined ? clamp01(signals.callerOpenness) : 0.5;

  const strategyId = signals.offeredStrategyId?.trim() || null;
  const isRepeat = strategyId !== null && state.offeredStrategies.includes(strategyId);
  const offeredStrategies =
    strategyId !== null && !isRepeat
      ? [...state.offeredStrategies.slice(-11), strategyId]
      : state.offeredStrategies;
  const repeatedStrategyCount = isRepeat ? state.repeatedStrategyCount + 1 : 0;

  const receptivity = safetySuppressed
    ? 0
    : round4(
        clamp01(
          state.receptivity * 0.45 +
            (0.55 * openness + 0.25) -
            0.45 * resistance -
            0.3 * distress -
            0.18 * hedging -
            0.12 * mismatch
        )
      );
  const readinessShift =
    signals.resistance?.readiness !== undefined ? (signals.resistance.readiness - 0.5) * 0.3 : 0;
  const momentum = safetySuppressed
    ? -0.5
    : round4(
        clampUnit(
          state.momentum * 0.65 +
            (openness - 0.5) * 0.5 -
            resistance * 0.4 -
            (isRepeat ? 0.35 : 0) -
            distress * 0.25 +
            readinessShift
        )
      );
  const turnCount = state.turnCount + 1;
  const turnsSinceLastQuestion = signals.assistantAskedQuestion
    ? 0
    : state.turnsSinceLastQuestion + 1;
  const stage = nextStage(
    state.stage,
    safetySuppressed,
    distress,
    resistance,
    momentum,
    receptivity,
    repeatedStrategyCount,
    turnCount
  );

  log.debug(
    {
      sessionId: state.sessionId,
      turnCount,
      stage,
      receptivity,
      resistance,
      hedging,
      safetySuppressed,
    },
    'CST_STATE_UPDATED'
  );
  return {
    ...state,
    stage,
    momentum,
    receptivity,
    resistance: round4(resistance),
    hedging: round4(hedging),
    voiceTextMismatch: round4(mismatch),
    distressLevel: round4(distress),
    turnCount,
    turnsSinceLastQuestion,
    offeredStrategies,
    repeatedStrategyCount,
    safetySuppressed,
  };
}

/** Emits a structured live director/coach guidance hint, or `null` when flag is off. */
export function emitCoachingGuidance(
  state: CoachingState,
  safety?: ReasoningSafetyContext,
  env: Env = process.env
): CoachingGuidanceHint | null {
  if (!coachingStateTrackerEnabled(env)) return null;
  const hint = selectCoachingHint(state, safety);
  log.info(
    {
      sessionId: state.sessionId,
      turnCount: state.turnCount,
      stage: state.stage,
      hintCode: hint.code,
      reason: hint.reason,
    },
    'CST_GUIDANCE_EMITTED'
  );
  return hint;
}

/** Converts a CST hint into a `ContextPacket` guidance note, or `null` when flag is off. */
export function buildCoachingGuidanceNote(
  state: CoachingState,
  safety?: ReasoningSafetyContext,
  env: Env = process.env
): ReasoningGuidanceNote | null {
  const hint = emitCoachingGuidance(state, safety, env);
  if (!hint) return null;
  return {
    id: `cst:${hint.code}`,
    kind: hint.kind,
    source: 'coaching-state-tracker.ts',
    text: hint.noteText,
    ...(hint.axes ? { axes: hint.axes } : {}),
  };
}
