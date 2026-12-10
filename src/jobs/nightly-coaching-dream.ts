/**
 * Nightly Coaching Dream — Wave 11 PR 11.2 Orchestrator.
 *
 * Composes PR 11.1's pure 7-30 day delayed-outcome reward objective with PR 11.2's
 * behavioral science bounded context:
 * 1. Updates PEARL / cMABxBCT contextual coaching bandit from delayed outcomes.
 * 2. Grades call transcripts with the automated MITI 4.2.1 fidelity gate.
 * 3. Runs (or auto-defers on high cognitive load) CHI 2026 AACT Voice Decision Rooms.
 * 4. Distills both successful and failed turns into personal ReasoningBank / AMARIS.
 * 5. Computes the caller-inspectable Objective Life-Outcome Scorecard.
 *
 * Every behavioral feature is strictly gated behind off-by-default flags. Never logs PII.
 *
 * @module jobs/nightly-coaching-dream
 */

import {
  evaluateDirectorMitiFidelity,
  mitiFidelityGate,
} from '../agents/personas/director-directs.js';
import type { Env } from '../config/env-flag.js';
import {
  assertRewardPurity,
  computeDelayedOutcomeReward,
  DEFAULT_DELAYED_REWARD_WEIGHTS,
  type DelayedOutcomeObservation,
  type DelayedOutcomeRewardResult,
  type DelayedRewardWeights,
} from '../intelligence/adaptation/index.js';
import {
  assertBanditRewardPure,
  assessDecisionRoomReadiness,
  BANDIT_HIGH_LOAD_MASK_THRESHOLD,
  BanditRewardPurityError,
  BCT_ARMS,
  CALIBRATION_HORIZONS_DAYS,
  callerAskedForAdvice,
  classifyMitiUtterance,
  computeDecisionBrierScore,
  computeLifeOutcomeScorecard,
  createEmptyReasoningBank,
  createInitialBctBanditState,
  DECISION_ROOM_BUDGET_SEC,
  DECISION_ROOM_LOAD_THRESHOLDS,
  distillCoachingEpisode,
  encodeBctContext,
  formatCallerScorecardSummary,
  gradeMitiSession,
  isCmabBctCoachingOn,
  isMitiFidelityGateOn,
  isMitiNonAdherentNote,
  isReasoningBankStrategyOn,
  isVoiceDecisionRoomAactOn,
  MITI_THRESHOLDS,
  retrieveRelevantStrategies,
  RUBICON_PHASES,
  runVoiceDecisionRoomSession,
  selectBctArm,
  selectStaticRuleBct,
  updateBctBandit,
  type AcousticCognitiveLoad,
  type AmarisRubricDiagnostic,
  type BanditDelayedReward,
  type BctArm,
  type BctArmPosterior,
  type BctBanditState,
  type BctContext,
  type BctSelectionResult,
  type CalibrationPredictionRecord,
  type CallerScorecardView,
  type CoachingEpisodeTrace,
  type CoachingFailureMode,
  type DecisionHyperedgeRecord,
  type DecisionRoomReadiness,
  type DecisionRoomStage,
  type DecisionRoomStageId,
  type LifeOutcomeScorecard,
  type LifeOutcomeScorecardInput,
  type MitiBehaviorCode,
  type MitiSessionReport,
  type MitiTurn,
  type MitiUtteranceGrade,
  type MitiViolationCode,
  type ReasoningBankState,
  type ReasoningBankUpdateResult,
  type ResolvedDecisionPrediction,
  type RetrievedStrategies,
  type RubiconPhase,
  type ScorecardDimension,
  type StrategyMemoryNode,
  type StrategyOutcome,
  type StrategyRetrievalQuery,
  type VoiceDecisionRoomRequest,
  type VoiceDecisionRoomResult,
} from '../intelligence/coaching/index.js';
import { createLogger } from '../utils/safe-logger.js';

const log = createLogger({ module: 'nightly-coaching-dream' });

export interface NightlyCoachingDreamInput {
  readonly banditState: BctBanditState;
  readonly reasoningBank: ReasoningBankState;
  readonly lastArm: BctArm;
  readonly context: BctContext;
  readonly delayedObservation: DelayedOutcomeObservation;
  readonly rewardWeights?: DelayedRewardWeights;
  readonly transcript: readonly MitiTurn[];
  readonly episodeTrace: CoachingEpisodeTrace;
  readonly decisionRequest?: VoiceDecisionRoomRequest;
  readonly scorecardInput: Omit<LifeOutcomeScorecardInput, 'mitiReport'>;
}

export interface NightlyCoachingDreamResult {
  readonly reward: DelayedOutcomeRewardResult;
  readonly nextBanditState: BctBanditState;
  readonly nextSelection: BctSelectionResult;
  readonly mitiReport: MitiSessionReport | null;
  readonly decisionRoom: VoiceDecisionRoomResult | null;
  readonly reasoningBankUpdate: ReasoningBankUpdateResult;
  readonly retrievedStrategies: RetrievedStrategies;
  readonly scorecard: LifeOutcomeScorecard;
  readonly callerScorecardView: CallerScorecardView;
}

/**
 * Executes one Nightly Coaching Dream cycle backed strictly by PR 11.1's
 * verified delayed-outcome reward objective.
 */
export function runNightlyCoachingDream(
  input: NightlyCoachingDreamInput,
  env: Env = process.env
): NightlyCoachingDreamResult {
  const weights = input.rewardWeights ?? DEFAULT_DELAYED_REWARD_WEIGHTS;
  assertRewardPurity(weights, input.delayedObservation);
  const reward = computeDelayedOutcomeReward(input.delayedObservation, weights);

  const nextBanditState = updateBctBandit(
    input.banditState,
    input.lastArm,
    input.context,
    reward,
    env
  );
  const nextSelection = selectBctArm(nextBanditState, input.context, env);

  const mitiReport = evaluateDirectorMitiFidelity(input.transcript, env);
  const decisionRoom = input.decisionRequest
    ? runVoiceDecisionRoomSession(input.decisionRequest, env)
    : null;

  const reasoningBankUpdate = distillCoachingEpisode(input.reasoningBank, input.episodeTrace, env);
  const retrievedStrategies = retrieveRelevantStrategies(reasoningBankUpdate.state, {
    domain: input.episodeTrace.domain,
    rubiconPhase: input.context.rubiconPhase,
    acousticLoad: input.context.acousticLoad,
  });

  const scorecard = computeLifeOutcomeScorecard({
    ...input.scorecardInput,
    mitiReport,
  });
  const callerScorecardView = formatCallerScorecardSummary(scorecard);

  log.info(
    {
      rewardScore: reward.score,
      banditActive: nextSelection.active,
      mitiGateOn: mitiFidelityGate(env),
      decisionStatus: decisionRoom?.status ?? 'none',
      reasoningBankActive: reasoningBankUpdate.active,
      lifeOutcomeIndex: scorecard.lifeOutcomeIndex,
    },
    'Completed nightly coaching dream pass'
  );

  return {
    reward,
    nextBanditState,
    nextSelection,
    mitiReport,
    decisionRoom,
    reasoningBankUpdate,
    retrievedStrategies,
    scorecard,
    callerScorecardView,
  };
}

export {
  assertBanditRewardPure,
  assessDecisionRoomReadiness,
  BANDIT_HIGH_LOAD_MASK_THRESHOLD,
  BanditRewardPurityError,
  BCT_ARMS,
  CALIBRATION_HORIZONS_DAYS,
  callerAskedForAdvice,
  classifyMitiUtterance,
  computeDecisionBrierScore,
  computeLifeOutcomeScorecard,
  createEmptyReasoningBank,
  createInitialBctBanditState,
  DECISION_ROOM_BUDGET_SEC,
  DECISION_ROOM_LOAD_THRESHOLDS,
  distillCoachingEpisode,
  encodeBctContext,
  evaluateDirectorMitiFidelity,
  formatCallerScorecardSummary,
  gradeMitiSession,
  isCmabBctCoachingOn,
  isMitiFidelityGateOn,
  isMitiNonAdherentNote,
  isReasoningBankStrategyOn,
  isVoiceDecisionRoomAactOn,
  MITI_THRESHOLDS,
  mitiFidelityGate,
  retrieveRelevantStrategies,
  RUBICON_PHASES,
  runVoiceDecisionRoomSession,
  selectBctArm,
  selectStaticRuleBct,
  updateBctBandit,
  type AcousticCognitiveLoad,
  type AmarisRubricDiagnostic,
  type BanditDelayedReward,
  type BctArm,
  type BctArmPosterior,
  type BctBanditState,
  type BctContext,
  type BctSelectionResult,
  type CalibrationPredictionRecord,
  type CallerScorecardView,
  type CoachingEpisodeTrace,
  type CoachingFailureMode,
  type DecisionHyperedgeRecord,
  type DecisionRoomReadiness,
  type DecisionRoomStage,
  type DecisionRoomStageId,
  type LifeOutcomeScorecard,
  type LifeOutcomeScorecardInput,
  type MitiBehaviorCode,
  type MitiSessionReport,
  type MitiTurn,
  type MitiUtteranceGrade,
  type MitiViolationCode,
  type ReasoningBankState,
  type ReasoningBankUpdateResult,
  type ResolvedDecisionPrediction,
  type RetrievedStrategies,
  type RubiconPhase,
  type ScorecardDimension,
  type StrategyMemoryNode,
  type StrategyOutcome,
  type StrategyRetrievalQuery,
  type VoiceDecisionRoomRequest,
  type VoiceDecisionRoomResult,
};
