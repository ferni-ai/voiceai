/**
 * Wave 11 PR 11.1 — Delayed-Outcome Style-Profile & Per-Caller Endpointing Learner.
 *
 * Public barrel for the adaptation bounded context (PAHF dual-channel learning,
 * ID-TAP interpretable interaction policies, per-caller endpointing patience, and
 * 7-30 day delayed-outcome reward purity guards).
 *
 * @module intelligence/adaptation
 */

export {
  assertRewardPurity,
  computeDelayedOutcomeReward,
  DEFAULT_DELAYED_REWARD_WEIGHTS,
  FORBIDDEN_REWARD_KEYS,
  RewardPurityError,
  type DelayedOutcomeObservation,
  type DelayedOutcomeRewardResult,
  type DelayedRewardWeights,
} from './delayed-outcome-reward.js';

export {
  computePostActionDriftCorrection,
  evaluatePreActionClarification,
  POLICY_DIMENSIONS,
  type CircadianOutreachWindow,
  type PahfChannelUpdate,
  type PolicyDimension,
  type PostActionFeedback,
  type PreActionDecision,
} from './pahf-loop.js';

export {
  DEFAULT_ENDPOINTING_POLICY,
  ENDPOINTING_BOUNDS,
  resetEndpointingPolicy,
  sanitizeEndpointingPolicy,
  updateEndpointingPolicy,
  type EndpointingCallSignal,
  type EndpointingPolicy,
  type PauseHoldPolicy,
} from './endpointing-calibrator.js';

export {
  createNeutralInteractionPolicy,
  inspectInteractionPolicy,
  isLearnerWriteBlocked,
  resetInteractionPolicy,
  type AccountSafetyStatus,
  type InspectedDimension,
  type InspectedPolicyView,
  type InteractionPolicyProfile,
  type SafetyBlockResult,
} from './policy-profile.js';

export {
  applyPolicyLearningStep,
  runNightlyStyleAdaptation,
  type NightlyAdaptationInput,
  type NightlyAdaptationResult,
  type PolicyUpdateOutcome,
  type StyleProfilePersistencePort,
} from './id-tap-policy-learner.js';
