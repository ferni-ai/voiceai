/**
 * Public barrel for Frontier 2027 Spreading Activation & Prospective Wisdom.
 *
 * @module services/prospective-wisdom
 */

export {
  runSpreadingActivation,
  type ActivationHyperedge,
  type SpreadingActivationOptions,
} from './spreading-activation.js';

export {
  evaluateProspectiveTriggers,
  surfaceRelevantLessons,
  synthesizeDecisionWisdom,
  type DecisionOutcomeRecord,
  type LiveContextCue,
  type ProspectiveIntention,
} from './wisdom-ledger.js';
