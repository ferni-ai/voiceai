/**
 * Ambient Reactivity Module
 *
 * Detects environmental audio changes and adjusts voice agent behavior.
 *
 * Key capabilities:
 * - Maintain rolling noise baseline
 * - Detect noise increases/decreases (doorbell, crowd, etc.)
 * - Trigger TTS adjustments (volume, clarity, speed)
 * - Generate verbal acknowledgments for major interruptions
 *
 * @module ambient-reactivity
 */

// Re-export types
export type {
  AudioSnapshot,
  EnvironmentAcknowledgment,
  EnvironmentEvent,
  EnvironmentEventType,
  EnvironmentTrackerState,
  EnvironmentTtsAdjustment,
  EventSeverity,
} from './types.js';

// Re-export tracker
export {
  ENVIRONMENT_CONFIG,
  EnvironmentTracker,
  environmentTracker,
  getActiveEnvironmentTrackerCount,
  getEnvironmentTracker,
  peekEnvironmentTracker,
  resetEnvironmentTracker,
} from './environment-tracker.js';

export {
  DOORBELL_HOLD_MS,
  ambientRoomWinksEnabled,
  type AmbientRoomHint,
} from './ambient-room-winks.js';
