/**
 * Ambient Mode Service
 *
 * > "Better than human means being there even when we're not talking."
 *
 * Continuous background presence that knows where you are, what time it is,
 * and gently nudges when it matters.
 *
 * ## Privacy First
 *
 * - Location is coarse (home/work/gym), not exact coordinates
 * - All tracking is opt-in
 * - User sets quiet hours
 * - Nudges are gentle, never pushy
 *
 * ## What We Know
 *
 * | Context | How Ferni Uses It |
 * |---------|-------------------|
 * | Time of day | "It's late, how are you sleeping?" |
 * | Location type | "How was the gym?" |
 * | Post-meeting | "How'd that meeting go?" |
 * | Commute | "Got a moment while traveling?" |
 *
 * ## Usage
 *
 * ```typescript
 * import { ambientMode } from './services/ambient-mode';
 *
 * // Handle sync from mobile app
 * const response = await ambientMode.handleSync(request);
 *
 * // Get context for LLM
 * const context = await ambientMode.getContextInjection(userId);
 * ```
 *
 * @module services/ambient-mode
 */

import { createLogger } from '../../utils/safe-logger.js';

// Re-export types
export type {
  AmbientState,
  AmbientNudge,
  NudgeType,
  AmbientPreferences,
  AmbientContext,
  AmbientSyncRequest,
  AmbientSyncResponse,
  AmbientRule,
  AmbientCondition,
  LearnedLocation,
  AmbientInsights,
} from './types.js';

// Re-export state manager functions
export {
  storeAmbientState,
  getAmbientState,
  getAmbientPreferences,
  updateAmbientPreferences,
  evaluateNudge,
  handleAmbientSync,
  buildAmbientContext,
  getAmbientContextInjection,
  ambientStateManager,
} from './ambient-state-manager.js';

const log = createLogger({ module: 'ambient-mode' });

// ============================================================================
// UNIFIED API
// ============================================================================

import {
  handleAmbientSync,
  getAmbientState,
  getAmbientPreferences,
  updateAmbientPreferences,
  buildAmbientContext,
  getAmbientContextInjection,
  evaluateNudge,
} from './ambient-state-manager.js';
import type { AmbientSyncRequest, AmbientPreferences, NudgeType } from './types.js';
import {
  feedAmbientSyncToGlobalWorkspace,
  loadGlobalWorkspaceContinuity,
} from '../sentient-mind/gwt-workspace-runtime.js';

/**
 * Unified Ambient Mode API
 */
export const ambientMode = {
  /**
   * Handle ambient sync from mobile app
   */
  handleSync: async (request: AmbientSyncRequest) => {
    const response = await handleAmbientSync(request);
    void feedAmbientSyncToGlobalWorkspace(request);
    return response;
  },

  /**
   * Get current ambient state for user
   */
  getState: getAmbientState,

  /**
   * Get user's ambient preferences
   */
  getPreferences: getAmbientPreferences,

  /**
   * Update user's ambient preferences
   */
  updatePreferences: updateAmbientPreferences,

  /**
   * Build ambient context for a user
   */
  buildContext: buildAmbientContext,

  /**
   * Get ambient context injection for LLM
   */
  getContextInjection: getAmbientContextInjection,

  /**
   * Evaluate if a nudge should be sent
   */
  evaluateNudge,

  /**
   * Check if ambient mode is enabled for user
   */
  isEnabled: async (userId: string): Promise<boolean> => {
    const prefs = await getAmbientPreferences(userId);
    return prefs?.enabled ?? false;
  },

  /**
   * Enable ambient mode for user
   */
  enable: async (userId: string): Promise<void> => {
    await updateAmbientPreferences(userId, {
      enabled: true,
      allowLocation: true,
      allowActivityDetection: true,
      allowPushNudges: true,
      maxNudgesPerDay: 3,
      allowedNudgeTypes: [
        'morning_checkin',
        'evening_reflection',
        'post_meeting',
        'workout_encouragement',
      ] as NudgeType[],
    });
    log.info({ userId }, 'Ambient mode enabled');
  },

  /**
   * Disable ambient mode for user
   */
  disable: async (userId: string): Promise<void> => {
    await updateAmbientPreferences(userId, {
      enabled: false,
    });
    log.info({ userId }, 'Ambient mode disabled');
  },

  /**
   * Set quiet hours for user
   */
  setQuietHours: async (
    userId: string,
    startTime: string, // HH:MM
    endTime: string // HH:MM
  ): Promise<void> => {
    await updateAmbientPreferences(userId, {
      quietHoursStart: startTime,
      quietHoursEnd: endTime,
    });
    log.info({ userId, startTime, endTime }, 'Quiet hours set');
  },
};

// ============================================================================
// CONTEXT BUILDER INTEGRATION
// ============================================================================

import type { ContextInjection } from '../../intelligence/context-builders/core/types.js';

/**
 * Build ambient awareness context injection
 *
 * Priority: 72 (below visual at 74, above general at 70)
 */
export async function buildAmbientModeInjection(userId: string): Promise<ContextInjection | null> {
  try {
    const [context, workspaceCue] = await Promise.all([
      buildAmbientContext(userId),
      loadGlobalWorkspaceContinuity(userId),
    ]);

    const ambientContent = context.hasAmbientData ? await getAmbientContextInjection(userId) : '';
    const content = [ambientContent, workspaceCue].filter(Boolean).join('\n\n');
    if (!content) return null;

    return {
      id: 'ambient-mode',
      source: 'ambient-mode',
      content,
      priority: 'standard',
      category: 'better-than-human',
      confidence: 0.8,
    };
  } catch (error) {
    log.debug({ error: String(error), userId }, 'Failed to build ambient mode injection');
    return null;
  }
}

export default ambientMode;
