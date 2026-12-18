/**
 * Better Than Human Analytics
 *
 * Tracks usage and effectiveness of superhuman capabilities.
 * Helps us understand what's working and optimize.
 *
 * @module @ferni/superhuman/analytics
 */

import { createLogger } from '../../utils/safe-logger.js';

const logger = createLogger({ module: 'BetterThanHumanAnalytics' });

// ============================================================================
// TYPES
// ============================================================================

/**
 * All 30+ superhuman capabilities tracked by Ferni.
 *
 * ORIGINAL 10 (Core Superhuman Capabilities - Jan 2024):
 * These are the foundational "better than any human friend" features
 *
 * ENHANCED 9 (December 2024):
 * Context and timing intelligence
 *
 * LEGACY 12 (Earlier capabilities):
 * Original tracking categories
 */
import {
  ALL_CAPABILITIES,
  type SuperhumanCapability,
  type CapabilityUsageEvent,
  type CapabilityEffectivenessEvent,
  type CapabilityStats,
} from './analytics-types.js';
export {
  ALL_CAPABILITIES,
  type SuperhumanCapability,
  type CapabilityEffectivenessEvent,
  type CapabilityStats,
};

// ============================================================================
// PERSISTENCE LAYER
// ============================================================================

import {
  persistUsageEvent,
  persistEffectivenessEvent,
  getPersistedCapabilityStats,
  getTopCapabilities as getTopCapabilitiesFromDb,
  getUserFeedbackHistory,
  getEffectivenessTrend,
  updateAggregates,
} from './analytics-persistence.js';

// Re-export persistence functions for external use
export { getUserFeedbackHistory, getEffectivenessTrend, updateAggregates };

// ============================================================================
// IN-MEMORY STORAGE (Backup + Fast Access)
// Falls back to Firestore for durability
// ============================================================================

const usageEvents: CapabilityUsageEvent[] = [];
const effectivenessEvents: CapabilityEffectivenessEvent[] = [];

// Keep only last N events to prevent memory issues
const MAX_EVENTS = 10000;

function pruneEvents(): void {
  if (usageEvents.length > MAX_EVENTS) {
    usageEvents.splice(0, usageEvents.length - MAX_EVENTS);
  }
  if (effectivenessEvents.length > MAX_EVENTS) {
    effectivenessEvents.splice(0, effectivenessEvents.length - MAX_EVENTS);
  }
}

// ============================================================================
// TRACKING FUNCTIONS
// ============================================================================

/**
 * Track when a capability is used
 * Persists to both in-memory (fast) and Firestore (durable)
 */
export function trackCapabilityUsage(event: Omit<CapabilityUsageEvent, 'timestamp'>): void {
  const fullEvent: CapabilityUsageEvent = {
    ...event,
    timestamp: new Date(),
  };

  // In-memory for fast access
  usageEvents.push(fullEvent);
  pruneEvents();

  // Persist to Firestore (fire-and-forget, don't block)
  persistUsageEvent(fullEvent).catch((e) => {
    logger.debug({ error: String(e) }, 'Failed to persist usage event');
  });

  logger.debug(
    {
      capability: event.capability,
      actionType: event.actionType,
      wasApplied: event.wasApplied,
      userId: event.userId,
    },
    'Capability usage tracked'
  );
}

/**
 * Track user reaction to a capability
 * Persists to both in-memory (fast) and Firestore (durable)
 */
export function trackCapabilityEffectiveness(
  event: Omit<CapabilityEffectivenessEvent, 'timestamp'>,
  context?: { insight?: string; userTranscript?: string }
): void {
  const fullEvent: CapabilityEffectivenessEvent = {
    ...event,
    timestamp: new Date(),
  };

  // In-memory for fast access
  effectivenessEvents.push(fullEvent);
  pruneEvents();

  // Persist to Firestore (fire-and-forget, don't block)
  persistEffectivenessEvent(fullEvent, context).catch((e) => {
    logger.debug({ error: String(e) }, 'Failed to persist effectiveness event');
  });

  logger.debug(
    {
      capability: event.capability,
      reaction: event.userReaction,
      userId: event.userId,
    },
    'Capability effectiveness tracked'
  );
}

/**
 * Track an action from the orchestrator
 */
export function trackAction(
  capability: SuperhumanCapability,
  actionType: string,
  context: {
    userId: string;
    sessionId: string;
    personaId: string;
    turnCount: number;
    sessionCount: number;
    priority: number;
    wasApplied: boolean;
  }
): void {
  trackCapabilityUsage({
    capability,
    actionType,
    ...context,
  });
}

// ============================================================================
// ANALYSIS FUNCTIONS
// ============================================================================

/**
 * All capabilities for iteration
 */

/**
 * Get statistics for all capabilities
 */
export function getCapabilityStats(): CapabilityStats[] {
  const capabilities = ALL_CAPABILITIES;

  return capabilities.map((capability) => {
    const usage = usageEvents.filter((e) => e.capability === capability);
    const effectiveness = effectivenessEvents.filter((e) => e.capability === capability);

    return {
      capability,
      totalUsage: usage.length,
      appliedCount: usage.filter((e) => e.wasApplied).length,
      positiveReactions: effectiveness.filter((e) => e.userReaction === 'positive').length,
      neutralReactions: effectiveness.filter((e) => e.userReaction === 'neutral').length,
      negativeReactions: effectiveness.filter((e) => e.userReaction === 'negative').length,
      averagePriority:
        usage.length > 0 ? usage.reduce((sum, e) => sum + e.priority, 0) / usage.length : 0,
    };
  });
}

/**
 * Get stats for a specific user
 */
export function getUserCapabilityStats(userId: string): CapabilityStats[] {
  return ALL_CAPABILITIES.map((capability) => {
    const usage = usageEvents.filter((e) => e.capability === capability && e.userId === userId);
    const effectiveness = effectivenessEvents.filter(
      (e) => e.capability === capability && e.userId === userId
    );

    return {
      capability,
      totalUsage: usage.length,
      appliedCount: usage.filter((e) => e.wasApplied).length,
      positiveReactions: effectiveness.filter((e) => e.userReaction === 'positive').length,
      neutralReactions: effectiveness.filter((e) => e.userReaction === 'neutral').length,
      negativeReactions: effectiveness.filter((e) => e.userReaction === 'negative').length,
      averagePriority:
        usage.length > 0 ? usage.reduce((sum, e) => sum + e.priority, 0) / usage.length : 0,
    };
  });
}

/**
 * Get most effective capabilities (by positive reaction rate)
 */
export function getMostEffectiveCapabilities(): Array<{
  capability: SuperhumanCapability;
  effectivenessRate: number;
  sampleSize: number;
}> {
  const stats = getCapabilityStats();

  return stats
    .map((s) => {
      const totalReactions = s.positiveReactions + s.neutralReactions + s.negativeReactions;
      return {
        capability: s.capability,
        effectivenessRate: totalReactions > 0 ? s.positiveReactions / totalReactions : 0,
        sampleSize: totalReactions,
      };
    })
    .filter((s) => s.sampleSize >= 5) // Only include capabilities with enough data
    .sort((a, b) => b.effectivenessRate - a.effectivenessRate);
}

/**
 * Get recent activity summary
 */
export function getRecentActivitySummary(minutes = 60): {
  totalUsage: number;
  appliedCount: number;
  byCapability: Record<SuperhumanCapability, number>;
} {
  const cutoff = new Date(Date.now() - minutes * 60 * 1000);
  const recentUsage = usageEvents.filter((e) => e.timestamp > cutoff);

  const byCapability = {} as Record<SuperhumanCapability, number>;
  for (const event of recentUsage) {
    byCapability[event.capability] = (byCapability[event.capability] || 0) + 1;
  }

  return {
    totalUsage: recentUsage.length,
    appliedCount: recentUsage.filter((e) => e.wasApplied).length,
    byCapability,
  };
}

/**
 * Clear all analytics (for testing)
 */
export function clearAnalytics(): void {
  usageEvents.length = 0;
  effectivenessEvents.length = 0;
  logger.debug('Analytics cleared');
}

// ============================================================================
// EXPORTS
// ============================================================================

export const betterThanHumanAnalytics = {
  trackUsage: trackCapabilityUsage,
  trackEffectiveness: trackCapabilityEffectiveness,
  trackAction,
  getStats: getCapabilityStats,
  getUserStats: getUserCapabilityStats,
  getMostEffective: getMostEffectiveCapabilities,
  getRecentActivity: getRecentActivitySummary,
  clear: clearAnalytics,
};

export default betterThanHumanAnalytics;
