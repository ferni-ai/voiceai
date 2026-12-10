/**
 * Wave 11 PR 11.2 — Superhuman Behavioral Science & Coaching Bounded Context.
 *
 * Public barrel for PEARL/cMABxBCT contextual coaching bandit, automated
 * MITI 4.2.1 fidelity grading, CHI 2026 AACT Voice Decision Room, personal
 * ReasoningBank / AMARIS strategy memory, and Objective Life-Outcome Scorecard.
 *
 * @module intelligence/coaching
 */

export {
  assertBanditRewardPure,
  BANDIT_HIGH_LOAD_MASK_THRESHOLD,
  BanditRewardPurityError,
  BCT_ARMS,
  createInitialBctBanditState,
  encodeBctContext,
  isCmabBctCoachingOn,
  RUBICON_PHASES,
  selectBctArm,
  selectStaticRuleBct,
  updateBctBandit,
  type BanditDelayedReward,
  type BctArm,
  type BctArmPosterior,
  type BctBanditState,
  type BctContext,
  type BctSelectionResult,
  type RubiconPhase,
} from './bct-bandit.js';

export {
  callerAskedForAdvice,
  classifyMitiUtterance,
  gradeMitiSession,
  isMitiFidelityGateOn,
  isMitiNonAdherentNote,
  MITI_THRESHOLDS,
  type MitiBehaviorCode,
  type MitiSessionReport,
  type MitiTurn,
  type MitiUtteranceGrade,
  type MitiViolationCode,
} from './miti-grader.js';

export {
  assessDecisionRoomReadiness,
  CALIBRATION_HORIZONS_DAYS,
  computeDecisionBrierScore,
  DECISION_ROOM_BUDGET_SEC,
  DECISION_ROOM_LOAD_THRESHOLDS,
  isVoiceDecisionRoomAactOn,
  runVoiceDecisionRoomSession,
  type AcousticCognitiveLoad,
  type CalibrationPredictionRecord,
  type DecisionHyperedgeRecord,
  type DecisionRoomReadiness,
  type DecisionRoomStage,
  type DecisionRoomStageId,
  type ResolvedDecisionPrediction,
  type VoiceDecisionRoomRequest,
  type VoiceDecisionRoomResult,
} from './decision-room-aact.js';

export {
  createEmptyReasoningBank,
  distillCoachingEpisode,
  isReasoningBankStrategyOn,
  retrieveRelevantStrategies,
  type AmarisRubricDiagnostic,
  type CoachingEpisodeTrace,
  type CoachingFailureMode,
  type ReasoningBankState,
  type ReasoningBankUpdateResult,
  type RetrievedStrategies,
  type StrategyMemoryNode,
  type StrategyOutcome,
  type StrategyRetrievalQuery,
} from './reasoning-bank.js';

export {
  computeLifeOutcomeScorecard,
  formatCallerScorecardSummary,
  type CallerScorecardView,
  type LifeOutcomeScorecard,
  type LifeOutcomeScorecardInput,
  type ScorecardDimension,
} from './life-outcome-scorecard.js';
