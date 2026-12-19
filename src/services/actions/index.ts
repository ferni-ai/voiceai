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

export {
  cancelGatedReminder,
  createGatedReminder,
  type ReminderGateOptions,
} from './action-gate.js';

export { constantTimeEqualHex } from './action-hash.js';

export type { ActionSafetyState } from './action-policy.js';

export {
  stageReadOnlyDraft,
  type DraftChannel,
  type DraftStagingStore,
  type StagedDraftCard,
} from './draft-staging.js';
