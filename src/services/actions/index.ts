/**
 * Public entry point for the Actions domain (`L3:agency`).
 *
 * Exposes UnifiedActionGate confirmation bridges and read-only draft staging
 * for outer orchestration layers.
 *
 * @module services/actions
 */

export {
  bridgeConfirmedOutboundExecution,
  bridgeOutboundToolCheck,
  bridgeTrustLevelCheck,
  gatedCalendarCreate,
  gatedCalendarDelete,
  gatedCalendarUpdate,
  isUnifiedActionGateEnabled,
} from './action-gate-bridge.js';

export type { UnifiedActionGate } from './action-gate.js';

export { gatedRepeatReminderCreate } from './gated-reminder.js';

export { constantTimeEqualHex, type ConfirmationMethod } from './action-hash.js';

export type { ActionSafetyState } from './action-policy.js';
export { liveSafetyState } from './live-safety.js';

export {
  stageReadOnlyDraft,
  type DraftChannel,
  type DraftStagingStore,
  type StagedDraftCard,
} from './draft-staging.js';
export type { ActionProposalRequest } from './action-gate-types.js';
export type { ConfirmationToken } from './action-hash.js';
