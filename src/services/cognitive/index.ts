/**
 * Public barrel for Frontier 2027 Cognitive Coaching primitives:
 * - Hierarchical Trait-State Bayesian Kalman filter + split-conformal intervals
 * - Delayed-feedback Contextual Uplift Bandit (pJITAI) + Active Inference scorer
 *
 * @module services/cognitive
 */

export {
  conformalInterval,
  createInitialTraitState,
  toCoachingContextVector,
  updateTraitState,
  type TraitStateObservation,
  type TraitStateSnapshot,
} from './trait-state-model.js';

export {
  COACHING_ARMS,
  createUpliftBandit,
  rankActiveInferenceQuestions,
  recordDelayedOutcome,
  selectCoachingMove,
  type ActiveInferenceCandidate,
  type CausalUpliftBanditState,
  type CoachingArm,
} from './causal-uplift-bandit.js';
