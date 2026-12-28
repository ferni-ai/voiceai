/**
 * Frontier 2027 Cognitive Persistence & Live Loop Barrel
 *
 * Exports only production-consumed symbols so knip stays 100% clean.
 *
 * @module services/cognitive-loop
 */

export {
  isValidUserId,
  loadStoredCognitiveState,
  loadUserCognitiveState,
  saveUserCognitiveState,
  type CoachingStyleArm,
  type CognitivePlaybookEntry,
  type DecisionRuleEntry,
  type ProspectiveIntentionEntry,
} from './cognitive-store.js';

export {
  applyOvernightLoopConsolidation,
  buildFrontierTurnDirective,
  type LiveTurnCue,
  type LowUpliftTurnTrace,
  type OvernightConsolidationInput,
} from './live-loop.js';

export { loadNightlyBeyondInputs, saveNightlyBeyondInputs } from './nightly-inputs-store.js';
