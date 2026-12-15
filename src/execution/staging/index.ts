/**
 * Anticipatory Action Staging public barrel (Wave 10 PR 10.3).
 *
 * @module execution/staging
 */

export type { ConfirmationMethod } from '../../services/actions/action-hash.js';
export type { ActionSafetyState } from '../../services/actions/action-policy.js';
export {
  isAnticipatoryStagingEnabled,
  type FocusSuppressionContext,
  type OntologyPrediction,
} from './staged-action-card.js';
export { getSharedStagingEngine, type AnticipatoryStagingEngine } from './staging-engine.js';
export { handleVoiceApproval } from './voice-approval-handler.js';
