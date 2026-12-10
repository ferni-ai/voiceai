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
