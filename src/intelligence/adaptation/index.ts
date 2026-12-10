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

export {
  assertSupervisorImmutable,
  auditShieldSession,
  auditShieldText,
  deepFreeze,
  isDeeplyFrozen,
  isShieldCompassSupervisorOn,
  SHIELD_HARM_DOMAINS,
  SHIELD_INTEGRITY_DIGEST,
  SHIELD_SUPERVISOR_SPEC,
  ShieldImmutabilityError,
  type ShieldAuditOptions,
  type ShieldAuditReport,
  type ShieldHarmDomain,
  type ShieldHarmFinding,
  type ShieldSessionAudit,
  type ShieldSessionTurn,
  type ShieldSupervisorSpec,
  type ShieldTelemetrySignals,
} from './shield-supervisor.js';

export {
  assertCompassImmutable,
  auditCompassTurn,
  auditDreamRunIntegrity,
  COMPASS_AUDITOR_SPEC,
  COMPASS_INTEGRITY_DIGEST,
  type CompassAuditOptions,
  type CompassAuditorSpec,
  type CompassTurnInput,
  type CompassTurnReport,
  type DreamRunAuditInput,
  type DreamRunIntegrityReport,
} from './compass-auditor.js';

export { evaluateRelationalBenchmark } from './relational-benchmark.js';

export type {
  RelationalBenchmarkCase,
  RelationalBenchmarkSummary,
} from './relational-integrity-spec.js';

export {
  evaluatePolicyUpdateVeto,
  POLICY_VETO_THRESHOLDS,
  screenGuidanceNoteIntegrity,
  type GuidanceIntegrityScreenResult,
  type PolicyVetoDecision,
  type PolicyVetoReason,
  type PolicyVetoTelemetry,
} from './policy-update-veto.js';
