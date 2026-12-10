/**
 * Public API for PR 5.3 Predictive Forward Model & Unified Proactive Dispatch Gate.
 *
 * Pure L3 domain/use-case package: zero Firestore imports.
 *
 * @module intelligence/prediction
 */

export { isPredictiveCompanionEnabled, isProactiveDispatchGateEnabled } from './flags.js';

export { runMomentRadar, type MomentRadarInput, type MomentRadarResult } from './moment-radar.js';
export { domainOwnerPersona } from './moment-radar-helpers.js';

export {
  PROBABILITY_MAX,
  PROBABILITY_MIN,
  buildCalibrationBuckets,
  buildCalibrationReport,
  calibrateProbability,
  clampProbability,
  computeRollingBrierScore,
  fitPlattCalibration,
  resolvePredictionOutcomeEntry,
  type BrierOptions,
  type FitPlattOptions,
  type ResolvePredictionInput,
  type ResolvedPredictionResult,
} from './outcome-calibrator.js';

export {
  DEFAULT_BASE_COOLDOWN_MS,
  DEFAULT_DAILY_CAP,
  DEFAULT_MAX_COOLDOWN_MS,
  DEFAULT_MIN_CALIBRATED_CONFIDENCE,
  DEFAULT_REACH_WINDOWS,
  DEFAULT_WEEKLY_CAP,
  computeExponentialBackoffMs,
  evaluateProactiveDispatchGate,
  evaluateProactiveDispatchIfEnabled,
  findNextReachWindowStart,
} from './proactive-dispatch-gate.js';

export {
  evaluateDueCueTriggers,
  type CueWakerInput,
  type CueWakerResult,
  type WokenCueCandidate,
} from './cue-waker.js';

export type {
  DispatchDecisionKind,
  DispatchReasonCode,
  ProactiveBudgetState,
  ProactiveChannel,
  ProactiveDispatchDecision,
  ProactiveDispatchRequest,
  ReachWindow,
} from './gate-types.js';

export {
  PREDICTION_SCHEMA_VERSION,
  type BeliefCalibrationBucket,
  type CalibrationBucket,
  type CalibrationObservation,
  type CalibrationReport,
  type PlattParameters,
  type PredictionBelief,
  type PredictionDomain,
  type PredictionResolutionOutcome,
  type PredictionSensitivityTier,
  type PredictionWindow,
  type RadarCallerReaction,
  type RadarCueTriggerInput,
  type RadarEdgeInput,
  type RadarEntityInput,
  type RadarFerniPromiseInput,
  type RadarGoalProgressInput,
  type RadarHyperedgeInput,
  type RadarIntervention,
  type RadarInterventionChannel,
  type RadarPersonaId,
  type RadarPredictionHorizon,
  type RadarPredictionKind,
  type RadarPredictionOutcome,
  type RadarPredictionRecord,
  type RadarPredictionStatus,
  type RadarStreakSignalInput,
  type RadarTensionSignalInput,
  type RadarTerminalStatus,
} from './types.js';
