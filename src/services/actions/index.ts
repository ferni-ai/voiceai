/**
 * Public entry point for the Actions domain (`L3:agency`).
 *
 * Exposes UnifiedActionGate confirmation bridges for outer orchestration layers.
 *
 * @module services/actions
 */

export {
  bridgeOutboundToolCheck,
  bridgeTrustLevelCheck,
  isUnifiedActionGateEnabled,
} from './action-gate-bridge.js';
export { getUnifiedActionGate, UnifiedActionGate } from './action-gate.js';
export { hashPrefix, type ConfirmationToken } from './action-hash.js';
export type { ActionDecision, ActionReasonCode, ActionSafetyState } from './action-policy.js';
export type { ActionChannel, ActionTier } from './action-tiers.js';
