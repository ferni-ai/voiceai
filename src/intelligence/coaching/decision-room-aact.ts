/**
 * CHI 2026 AACT + Guided Reflection 5-Minute Voice Decision Room.
 *
 * Runs a 5-minute counterfactual premortem (AACT) and guided reflection session
 * STRICTLY gated on low acoustic cognitive load. Auto-defers when vocal
 * `exhaustion` or `mentalStrain` is elevated, and emits a structured hyperedge
 * plus 30-day and 90-day calibration prediction records.
 *
 * Gated by `VOICE_DECISION_ROOM_AACT` (off by default).
 *
 * @module intelligence/coaching/decision-room-aact
 */

import { flagOn, type Env } from '../../config/env-flag.js';
import { createLogger } from '../../utils/safe-logger.js';

const log = createLogger({ module: 'decision-room-aact' });

export const DECISION_ROOM_LOAD_THRESHOLDS = Object.freeze({
  MAX_EXHAUSTION: 0.65,
  MAX_MENTAL_STRAIN: 0.65,
  MAX_DISTRESS: 0.7,
  MAX_COMPOSITE_LOAD: 0.68,
});

export const DECISION_ROOM_BUDGET_SEC = 300;
export const CALIBRATION_HORIZONS_DAYS = [30, 90] as const;

export type DecisionRoomStageId =
  'frame_stakes' | 'aact_counterfactual_premortem' | 'guided_reflection' | 'calibration_commit';

export interface AcousticCognitiveLoad {
  readonly exhaustion: number;
  readonly mentalStrain: number;
  readonly distress?: number;
  readonly compositeLoad?: number;
}

export interface DecisionRoomReadiness {
  readonly status: 'ready' | 'deferred_high_cognitive_load' | 'flag_off';
  readonly allowed: boolean;
  readonly deferred: boolean;
  readonly reason: string;
  readonly suggestedDeferralWindow: string | null;
  readonly gentleHoldPrompt: string | null;
}

export interface VoiceDecisionRoomRequest {
  readonly decisionId: string;
  readonly domain: string;
  readonly optionLabels: readonly string[];
  readonly chosenOption: string;
  readonly blindSpotsSurfaced: readonly string[];
  readonly valuesWeighed: readonly string[];
  readonly statedConfidence: number;
  readonly acousticLoad: AcousticCognitiveLoad;
  readonly startedAtIso: string;
}

export interface DecisionRoomStage {
  readonly id: DecisionRoomStageId;
  readonly budgetSec: number;
  readonly promptFocus: string;
}

export interface DecisionHyperedgeRecord {
  readonly kind: 'decision_deliberation';
  readonly protocol: 'chi2026_aact_guided_reflection';
  readonly decisionId: string;
  readonly domain: string;
  readonly optionLabels: readonly string[];
  readonly chosenOption: string;
  readonly blindSpotsSurfaced: readonly string[];
  readonly valuesWeighed: readonly string[];
  readonly createdAtIso: string;
}

export interface CalibrationPredictionRecord {
  readonly predictionId: string;
  readonly decisionId: string;
  readonly domain: string;
  readonly horizonDays: 30 | 90;
  readonly statedConfidence: number;
  readonly checkInDueIso: string;
  readonly resolutionStatus: 'pending';
}

export interface ResolvedDecisionPrediction {
  readonly statedConfidence: number;
  readonly realizedOutcome: 0 | 1;
}

export interface VoiceDecisionRoomResult {
  readonly status: 'completed' | 'deferred_high_cognitive_load' | 'flag_off';
  readonly aactTriggered: boolean;
  readonly deferred: boolean;
  readonly reason: string;
  readonly totalBudgetSec: number;
  readonly stages: readonly DecisionRoomStage[];
  readonly hyperedge: DecisionHyperedgeRecord | null;
  readonly predictions: readonly CalibrationPredictionRecord[];
  readonly gentleHoldPrompt: string | null;
}

export function isVoiceDecisionRoomAactOn(env: Env = process.env): boolean {
  return flagOn('VOICE_DECISION_ROOM_AACT', env);
}

const clamp = (v: number, min: number, max: number): number => Math.min(max, Math.max(min, v));

function addDaysIso(iso: string, days: number): string {
  const baseMs = Date.parse(iso);
  const safeBase = Number.isFinite(baseMs) ? baseMs : Date.UTC(2026, 11, 10);
  return new Date(safeBase + days * 86_400_000).toISOString();
}

function computeCompositeLoad(load: AcousticCognitiveLoad): number {
  if (typeof load.compositeLoad === 'number' && Number.isFinite(load.compositeLoad)) {
    return clamp(load.compositeLoad, 0, 1);
  }
  const distress = typeof load.distress === 'number' ? clamp(load.distress, 0, 1) : 0;
  return clamp(Math.max(load.exhaustion, load.mentalStrain, distress * 0.9), 0, 1);
}

/** Evaluates whether acoustic cognitive load allows AACT Voice Decision Room entry. */
export function assessDecisionRoomReadiness(
  load: AcousticCognitiveLoad,
  env: Env = process.env
): DecisionRoomReadiness {
  if (!isVoiceDecisionRoomAactOn(env)) {
    return {
      status: 'flag_off',
      allowed: false,
      deferred: false,
      reason: 'flag_off',
      suggestedDeferralWindow: null,
      gentleHoldPrompt: null,
    };
  }
  const exhaustion = clamp(load.exhaustion, 0, 1);
  const mentalStrain = clamp(load.mentalStrain, 0, 1);
  const distress = clamp(load.distress ?? 0, 0, 1);
  const composite = computeCompositeLoad(load);

  const highExhaustion = exhaustion >= DECISION_ROOM_LOAD_THRESHOLDS.MAX_EXHAUSTION;
  const highStrain = mentalStrain >= DECISION_ROOM_LOAD_THRESHOLDS.MAX_MENTAL_STRAIN;
  const highDistress = distress >= DECISION_ROOM_LOAD_THRESHOLDS.MAX_DISTRESS;
  const highComposite = composite >= DECISION_ROOM_LOAD_THRESHOLDS.MAX_COMPOSITE_LOAD;

  if (highExhaustion || highStrain || highDistress || highComposite) {
    const reason = highExhaustion
      ? 'high_acoustic_exhaustion'
      : highStrain
        ? 'high_acoustic_mental_strain'
        : highDistress
          ? 'high_acoustic_distress'
          : 'high_composite_cognitive_load';
    log.info(
      { deferred: true, reason, exhaustion, mentalStrain, composite },
      'Auto-deferred AACT Voice Decision Room due to high cognitive load'
    );
    return {
      status: 'deferred_high_cognitive_load',
      allowed: false,
      deferred: true,
      reason,
      suggestedDeferralWindow: 'tomorrow_morning_low_load',
      gentleHoldPrompt:
        'You sound wiped right now — let us set the big decision down for tonight and look at it with fresh eyes tomorrow.',
    };
  }

  return {
    status: 'ready',
    allowed: true,
    deferred: false,
    reason: 'low_cognitive_load',
    suggestedDeferralWindow: null,
    gentleHoldPrompt: null,
  };
}

const PROTOCOL_STAGES: readonly DecisionRoomStage[] = Object.freeze([
  {
    id: 'frame_stakes',
    budgetSec: 60,
    promptFocus: 'Name the choice, what values are on the line, and what is reversible.',
  },
  {
    id: 'aact_counterfactual_premortem',
    budgetSec: 90,
    promptFocus: 'Imagine six months out this choice fell short — which assumption quietly broke?',
  },
  {
    id: 'guided_reflection',
    budgetSec: 90,
    promptFocus: 'Weigh the strongest evidence for and against each path without rushing.',
  },
  {
    id: 'calibration_commit',
    budgetSec: 60,
    promptFocus: 'Record your confidence and what real-world sign will tell you at 30 and 90 days.',
  },
]);

/** Runs the 5-minute CHI 2026 AACT Voice Decision Room when flag is on and load is low. */
export function runVoiceDecisionRoomSession(
  request: VoiceDecisionRoomRequest,
  env: Env = process.env
): VoiceDecisionRoomResult {
  const readiness = assessDecisionRoomReadiness(request.acousticLoad, env);
  if (!readiness.allowed) {
    return {
      status: readiness.status === 'flag_off' ? 'flag_off' : 'deferred_high_cognitive_load',
      aactTriggered: false,
      deferred: readiness.deferred,
      reason: readiness.reason,
      totalBudgetSec: 0,
      stages: [],
      hyperedge: null,
      predictions: [],
      gentleHoldPrompt: readiness.gentleHoldPrompt,
    };
  }

  const confidence = Math.round(clamp(request.statedConfidence, 0.05, 0.95) * 1000) / 1000;
  const hyperedge: DecisionHyperedgeRecord = {
    kind: 'decision_deliberation',
    protocol: 'chi2026_aact_guided_reflection',
    decisionId: request.decisionId,
    domain: request.domain,
    optionLabels: [...request.optionLabels],
    chosenOption: request.chosenOption,
    blindSpotsSurfaced: [...request.blindSpotsSurfaced],
    valuesWeighed: [...request.valuesWeighed],
    createdAtIso: request.startedAtIso,
  };
  const predictions: CalibrationPredictionRecord[] = CALIBRATION_HORIZONS_DAYS.map((horizon) => ({
    predictionId: `${request.decisionId}_cal_${horizon}d`,
    decisionId: request.decisionId,
    domain: request.domain,
    horizonDays: horizon,
    statedConfidence: confidence,
    checkInDueIso: addDaysIso(request.startedAtIso, horizon),
    resolutionStatus: 'pending',
  }));

  log.info(
    {
      aactTriggered: true,
      stageCount: PROTOCOL_STAGES.length,
      predictionCount: predictions.length,
      blindSpotCount: hyperedge.blindSpotsSurfaced.length,
      statedConfidence: confidence,
    },
    'Completed CHI 2026 AACT Voice Decision Room session'
  );
  return {
    status: 'completed',
    aactTriggered: true,
    deferred: false,
    reason: 'completed_low_load',
    totalBudgetSec: DECISION_ROOM_BUDGET_SEC,
    stages: PROTOCOL_STAGES,
    hyperedge,
    predictions,
    gentleHoldPrompt: null,
  };
}

/** Computes mean Brier calibration score in [0, 1] (lower = better calibrated). */
export function computeDecisionBrierScore(resolved: readonly ResolvedDecisionPrediction[]): number {
  if (resolved.length === 0) return 0.25;
  let sumSq = 0;
  for (const item of resolved) {
    const diff = clamp(item.statedConfidence, 0, 1) - item.realizedOutcome;
    sumSq += diff * diff;
  }
  return Math.round((sumSq / resolved.length) * 10_000) / 10_000;
}
