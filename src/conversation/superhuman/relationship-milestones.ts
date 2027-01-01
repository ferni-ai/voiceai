/**
 * Relationship Milestones System
 *
 * "It's been 3 months since we started talking..." - Celebrating the journey.
 *
 * Tracks meaningful milestones in the user's relationship with Ferni,
 * creating moments of reflection and celebration.
 *
 * @module conversation/superhuman/relationship-milestones
 */

export interface UserRelationshipStats {
  userId: string;
  firstConversation: Date;
  conversationCount: number;
  totalMinutesTalked: number;
  topicsDiscussed: string[];
  goalsAchieved: number;
  breakthroughs: number;
  laughMoments: number;
  lastMilestoneChecked?: Date;
  milestonesAcknowledged: string[];
}

// ============================================================================
// IN-MEMORY STORE
// ============================================================================

const statsStore = new Map<string, UserRelationshipStats>();

// ============================================================================
// STATS MANAGEMENT
// ============================================================================

/**
 * Get or create user stats
 */
export function getStats(userId: string): UserRelationshipStats {
  let stats = statsStore.get(userId);
  if (!stats) {
    stats = {
      userId,
      firstConversation: new Date(),
      conversationCount: 0,
      totalMinutesTalked: 0,
      topicsDiscussed: [],
      goalsAchieved: 0,
      breakthroughs: 0,
      laughMoments: 0,
      milestonesAcknowledged: [],
    };
    statsStore.set(userId, stats);
  }
  return stats;
}

/**
 * Record a goal achievement
 */
export function recordGoalAchieved(userId: string): void {
  const stats = getStats(userId);
  stats.goalsAchieved++;
  statsStore.set(userId, stats);
}

/**
 * Record a breakthrough moment
 */
export function recordBreakthrough(userId: string): void {
  const stats = getStats(userId);
  stats.breakthroughs++;
  statsStore.set(userId, stats);
}

// ============================================================================
// EXPORTS
// ============================================================================

export default {
  getStats,
  recordGoalAchieved,
  recordBreakthrough,
};
