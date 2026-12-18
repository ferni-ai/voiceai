/**
 * Cross-Persona Insights Service
 *
 * Enables personas to share insights with each other that get injected
 * during handoffs or proactively surfaced during conversations.
 *
 * > "What Peter sees in the numbers, Maya needs to know about habits.
 *    What Maya sees in the patterns, Jordan needs to know about goals."
 *
 * INSIGHT TYPES:
 *
 * 1. HANDOFF INSIGHTS - Passed when transferring to another persona
 *    - Peter → Maya: "Stress spending detected - habit support needed"
 *    - Maya → Jordan: "Keystone habit driving momentum - great time for new goal"
 *    - Jordan → Nayan: "Major life transition in progress"
 *
 * 2. PROACTIVE INSIGHTS - Surfaced during conversations
 *    - "Peter noticed something about your spending patterns..."
 *    - "Maya wants to celebrate a habit milestone!"
 *    - "Jordan has a timeline update for your goal..."
 *
 * 3. CROSS-TEAM BRIEFINGS - Background context for any persona
 *    - Current streaks, goals in progress, recent patterns
 *
 * @module services/cross-persona-insights
 */

import { createLogger } from '../../utils/safe-logger.js';
import { getFinancialStore } from '../stores/financial-store.js';
import { getProductivityStore } from '../stores/productivity-store.js';
import { getInsightsBroadcast } from '../communication/insights-broadcast.js';
import {
  computeFinancialHealth,
  emptyFinancialHealth,
  type FinancialHealth,
} from './financial-health-status.js';
import {
  changeStoredInsights,
  insightChanges,
  isRecentDuplicate,
  readStoredInsights,
  type InsightChange,
} from './insight-store.js';

import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { filterTeamInsightsInProcess, rememberedTeamInsights } from './remembered-team-insights.js';
// Superhuman service imports for "Better than Human" insights
import {
  loadUserCommitments,
  assessBurnoutRisk,
  findDormantDreams,
  findUpcomingDates,
  type Commitment,
  type BurnoutAssessment,
} from '../superhuman/index.js';

const log = createLogger({ module: 'cross-persona-insights' });

// ============================================================================
// TYPES
// ============================================================================

export type InsightPriority = 'critical' | 'high' | 'normal' | 'low';
export type InsightSource = 'peter' | 'maya' | 'jordan' | 'nayan' | 'ferni' | 'system';
export type InsightTarget = InsightSource | 'all';

export interface CrossPersonaInsight {
  id: string;
  source: InsightSource;
  target: InsightTarget;
  priority: InsightPriority;
  content: string;
  category: string;
  createdAt: number;
  expiresAt: number;
  /** If true, surface proactively. If false, only on handoff. */
  proactive: boolean;
  /** If true, remove after surfacing once */
  oneTime: boolean;
  /** Additional context data */
  metadata?: Record<string, unknown>;
}

export interface InsightBriefing {
  /** Insights from other personas for the current persona */
  incomingInsights: CrossPersonaInsight[];
  /** Quick summary of cross-team status */
  teamStatus: TeamStatusSummary;
  /** Proactive discoveries to potentially surface */
  proactiveDiscoveries: string[];
  /** The high-priority proactive notes behind the "From <persona>:" discoveries */
  proactiveNotes: CrossPersonaInsight[];
}

export interface TeamStatusSummary {
  /** Current habit health (from Maya) */
  habitHealth: {
    activeHabits: number;
    totalStreakDays: number;
    keystoneActive: boolean;
    atRiskCount: number;
  };
  /** Current goal status (from Jordan) */
  goalStatus: {
    activeGoals: number;
    nearingCompletion: number;
    totalSaved: number;
  };
  /** Financial health (from Peter) */
  financialHealth: FinancialHealth;
}

// ============================================================================
// INSIGHT STORE
// ============================================================================

// This process's view: the stored insights (insight-store.ts) as last read, plus its own changes.
const userInsightsCache = new Map<string, CrossPersonaInsight[]>();
/** When each user's view was last read. Agent reads within READ_TTL_MS reuse it. */
const readAt = new Map<string, number>();
const reading = new Map<string, Promise<void>>();
const READ_TTL_MS = 30_000;

function getInsightsForUser(userId: string): CrossPersonaInsight[] {
  if (!userInsightsCache.has(userId)) {
    userInsightsCache.set(userId, []);
  }
  return userInsightsCache.get(userId)!;
}

/**
 * Reads the user's stored insights into the view. `fresh` (the app's routes) always
 * reads and throws on a failed read; otherwise a view read in the last 30 s is reused
 * and a failed read keeps the view.
 */
async function loadInsightsFromPersistence(userId: string, fresh = false): Promise<void> {
  if (!fresh && Date.now() - (readAt.get(userId) ?? 0) < READ_TTL_MS) return;
  if (!fresh && reading.has(userId)) return reading.get(userId);
  const read = readStoredInsights(getFirestoreDb(), userId).then((stored) => {
    const now = Date.now();
    if (stored)
      userInsightsCache.set(
        userId,
        stored.filter((i) => i.expiresAt > now)
      );
    readAt.set(userId, now);
  });
  if (!fresh)
    reading.set(
      userId,
      read.catch(() => undefined)
    );
  try {
    await read;
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to load insights from persistence');
    if (fresh) throw error;
  } finally {
    if (!fresh) reading.delete(userId);
  }
}

/** Applies a change to the view, then the store (insight-store.ts). `bg`: off-reply, retried. */
async function applyChange(userId: string, change: InsightChange, bg = false): Promise<void> {
  userInsightsCache.set(userId, change(getInsightsForUser(userId)));
  await changeStoredInsights(getFirestoreDb(), userId, change, { background: bg });
}
const logged = (): void => undefined; // insight-store.ts logs a failed write

// ============================================================================
// INSIGHT MANAGEMENT
// ============================================================================

/**
 * Add an insight to be shared with another persona
 */
export function addCrossPersonaInsight(
  userId: string,
  insight: Omit<CrossPersonaInsight, 'id' | 'createdAt' | 'expiresAt'>
): CrossPersonaInsight {
  const existing = getInsightsForUser(userId).find((i) => isRecentDuplicate(i, insight));
  if (existing) {
    log.debug(
      { userId, source: insight.source, category: insight.category },
      'Skipping duplicate insight'
    );
    return existing;
  }

  const fullInsight: CrossPersonaInsight = {
    ...insight,
    id: `insight_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
    createdAt: Date.now(),
    expiresAt: Date.now() + 24 * 60 * 60 * 1000, // 24 hours default
  };

  void applyChange(userId, insightChanges.add(fullInsight), true).catch(logged);

  log.info(
    {
      userId,
      insightId: fullInsight.id,
      source: insight.source,
      target: insight.target,
      priority: insight.priority,
    },
    '📨 Cross-persona insight added'
  );

  // 🔔 Broadcast to connected WebSocket clients for real-time notifications
  // Only broadcast high-priority or proactive insights to avoid noise
  if (insight.priority === 'high' || insight.priority === 'critical' || insight.proactive) {
    getInsightsBroadcast().publishInsight(userId, fullInsight);
  }

  return fullInsight;
}

/**
 * Options for getInsightsForPersona (legacy API support)
 */
interface GetInsightsOptions {
  includeAcknowledged?: boolean;
  maxAge?: number;
  minConfidence?: number;
}

/** Get insights targeted at a specific persona (2-arg and 3-arg legacy APIs). */
export function getInsightsForPersona(
  userId: string,
  personaId: string,
  options?: GetInsightsOptions
): SurfaceInsightItem[] {
  const insights = getInsightsForUser(userId);
  const now = Date.now();
  const normalizedPersona = normalizePersonaId(personaId);
  const maxAgeMs = options?.maxAge ? options.maxAge * 24 * 60 * 60 * 1000 : Infinity;
  const filtered = filterTeamInsightsInProcess(
    userId,
    insights.filter(
      (i) =>
        i.expiresAt > now &&
        (i.target === normalizedPersona || i.target === 'all') &&
        now - i.createdAt <= maxAgeMs
    )
  );
  return filtered.map((insight) => ({
    insight: {
      id: insight.id,
      category: insight.category,
      summary: insight.content,
      sourcePersona: insight.source,
    },
    relevanceScore:
      insight.priority === 'critical'
        ? 1.0
        : insight.priority === 'high'
          ? 0.8
          : insight.priority === 'normal'
            ? 0.6
            : 0.4,
  }));
}

/** Internal function to get raw insights for persona (used by other functions). */
function getInsightsForPersonaRaw(userId: string, personaId: string): CrossPersonaInsight[] {
  const now = Date.now();
  const normalizedPersona = normalizePersonaId(personaId);
  return filterTeamInsightsInProcess(
    userId,
    getInsightsForUser(userId).filter(
      (i) => i.expiresAt > now && (i.target === normalizedPersona || i.target === 'all')
    )
  );
}

/** Get proactive insights that should be surfaced */
export function getProactiveInsights(userId: string): CrossPersonaInsight[] {
  const now = Date.now();
  return filterTeamInsightsInProcess(
    userId,
    getInsightsForUser(userId).filter((i) => i.expiresAt > now && i.proactive)
  );
}

/**
 * Mark an insight as consumed (for one-time insights)
 */
export function consumeInsight(userId: string, insightId: string): void {
  const insight = getInsightsForUser(userId).find((i) => i.id === insightId);
  if (insight?.oneTime) {
    void applyChange(userId, insightChanges.remove(insightId), true).catch(logged);
    log.debug({ userId, insightId }, '🗑️ One-time insight consumed');
  }
}

/**
 * Clear expired insights
 */
export function clearExpiredInsights(userId: string): number {
  const now = Date.now();
  const removed = getInsightsForUser(userId).filter((i) => i.expiresAt <= now).length;
  if (removed > 0) {
    void applyChange(userId, insightChanges.dropExpired(now), true).catch(logged);
    log.debug({ userId, removed }, '🧹 Expired insights cleared');
  }

  return removed;
}

// ============================================================================
// TEAM STATUS GENERATION
// ============================================================================

/**
 * Generate a cross-team status summary for any persona
 */
export async function generateTeamStatus(userId: string): Promise<TeamStatusSummary> {
  const status: TeamStatusSummary = {
    habitHealth: {
      activeHabits: 0,
      totalStreakDays: 0,
      keystoneActive: false,
      atRiskCount: 0,
    },
    goalStatus: {
      activeGoals: 0,
      nearingCompletion: 0,
      totalSaved: 0,
    },
    financialHealth: emptyFinancialHealth(),
  };

  try {
    // Habit health (Maya's domain)
    const productivityStore = getProductivityStore();
    const userData = productivityStore.getFullUserData(userId);
    const habits = userData.enhancedHabits || [];
    const activeHabits = habits.filter((h) => h.isActive && !h.isPaused);

    status.habitHealth.activeHabits = activeHabits.length;
    status.habitHealth.totalStreakDays = activeHabits.reduce((sum, h) => sum + h.currentStreak, 0);
    status.habitHealth.keystoneActive = activeHabits.some(
      (h) => h.isKeystone && h.currentStreak >= 7
    );
    status.habitHealth.atRiskCount = activeHabits.filter(
      (h) => h.longestStreak >= 7 && h.currentStreak <= 1
    ).length;

    // Goal status (Jordan's domain)
    const financialStore = getFinancialStore();
    await financialStore.loadUserData(userId);
    const goals = financialStore.getActiveSavingsGoals(userId);

    status.goalStatus.activeGoals = goals.length;
    status.goalStatus.nearingCompletion = goals.filter(
      (g) => g.currentAmount / g.targetAmount >= 0.8
    ).length;
    status.goalStatus.totalSaved = goals.reduce((sum, g) => sum + g.currentAmount, 0);

    // Financial health (Peter's domain)
    status.financialHealth = computeFinancialHealth(financialStore, userId, goals);
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Could not generate full team status');
  }

  return status;
}

// ============================================================================
// PROACTIVE INSIGHT GENERATION
// ============================================================================

/**
 * Scan for cross-persona insights that should be generated
 * This runs periodically to detect patterns and create shareable insights
 *
 * Thresholds are intentionally LOW to generate insights frequently -
 * users should see team activity to feel the "six minds working together" promise.
 */
export async function scanForCrossPersonaInsights(userId: string): Promise<void> {
  try {
    const status = await generateTeamStatus(userId);

    // =========================================================================
    // PETER'S INSIGHTS (Financial patterns)
    // =========================================================================

    // Peter → Maya: Stress spending detected (lowered threshold: 2+ triggers)
    if (status.financialHealth.recentStressTriggers >= 2) {
      addCrossPersonaInsight(userId, {
        source: 'peter',
        target: 'maya',
        priority: 'high',
        content: `I noticed ${status.financialHealth.recentStressTriggers} stress-driven purchases recently. There might be an emotional pattern here - a healthy coping habit could help.`,
        category: 'stress-spending-pattern',
        proactive: true,
        oneTime: true,
      });
    }

    // Peter → Jordan: Budget constraint for planning (lowered: 75%)
    if (status.financialHealth.budgetUsedPercent > 75) {
      addCrossPersonaInsight(userId, {
        source: 'peter',
        target: 'jordan',
        priority: 'normal',
        content: `Budget is ${status.financialHealth.budgetUsedPercent}% used this month. Worth keeping in mind for any new plans.`,
        category: 'budget-awareness',
        proactive: false,
        oneTime: true,
      });
    }

    // Peter → All: Savings milestone (any progress)
    if (status.goalStatus.totalSaved > 0) {
      addCrossPersonaInsight(userId, {
        source: 'peter',
        target: 'all',
        priority: 'low',
        content: `$${status.goalStatus.totalSaved.toLocaleString()} saved toward goals. Every dollar is a vote for the future you want.`,
        category: 'savings-encouragement',
        proactive: false,
        oneTime: true,
      });
    }

    // =========================================================================
    // MAYA'S INSIGHTS (Habit patterns)
    // =========================================================================

    // Maya → Jordan: Any active habits = momentum
    if (status.habitHealth.activeHabits >= 1 && status.habitHealth.totalStreakDays >= 3) {
      addCrossPersonaInsight(userId, {
        source: 'maya',
        target: 'jordan',
        priority: 'normal',
        content: `${status.habitHealth.activeHabits} active habit${status.habitHealth.activeHabits > 1 ? 's' : ''} with ${status.habitHealth.totalStreakDays} total streak days. Consistency is building - great foundation for goals.`,
        category: 'habit-momentum',
        proactive: false,
        oneTime: true,
      });
    }

    // Maya → All: Keystone habit active (celebration!)
    if (status.habitHealth.keystoneActive) {
      addCrossPersonaInsight(userId, {
        source: 'maya',
        target: 'all',
        priority: 'high',
        content: `The keystone habit is holding strong! This one habit is making everything else easier. Protect it.`,
        category: 'keystone-celebration',
        proactive: true,
        oneTime: true,
      });
    }

    // Maya → All: Streak milestone (lowered: 7+ days)
    if (status.habitHealth.totalStreakDays >= 7) {
      addCrossPersonaInsight(userId, {
        source: 'maya',
        target: 'all',
        priority: 'normal',
        content: `${status.habitHealth.totalStreakDays} total streak days! Every day you show up, you're building a new identity.`,
        category: 'streak-milestone',
        proactive: true,
        oneTime: true,
      });
    }

    // System → Maya: At-risk habits (lowered: 1+ at risk)
    if (status.habitHealth.atRiskCount >= 1) {
      addCrossPersonaInsight(userId, {
        source: 'system',
        target: 'maya',
        priority: 'high',
        content: `${status.habitHealth.atRiskCount} habit${status.habitHealth.atRiskCount > 1 ? 's' : ''} might need attention - a streak was broken. Remember: setbacks are data, not failure.`,
        category: 'habit-support-needed',
        proactive: true,
        oneTime: true,
      });
    }

    // =========================================================================
    // JORDAN'S INSIGHTS (Goal progress)
    // =========================================================================

    // Jordan → Nayan: Life transition detected (lowered: 1+ near completion)
    if (status.goalStatus.nearingCompletion >= 1) {
      addCrossPersonaInsight(userId, {
        source: 'jordan',
        target: 'nayan',
        priority: 'normal',
        content: `A goal is ${status.goalStatus.nearingCompletion >= 2 ? 'nearly complete' : 'approaching completion'}. This might be a good time for reflection on what comes next.`,
        category: 'transition-reflection',
        proactive: false,
        oneTime: true,
      });
    }

    // Jordan → All: Active goals acknowledgment
    if (status.goalStatus.activeGoals >= 1) {
      addCrossPersonaInsight(userId, {
        source: 'jordan',
        target: 'all',
        priority: 'low',
        content: `${status.goalStatus.activeGoals} active goal${status.goalStatus.activeGoals > 1 ? 's' : ''} in progress. Each one represents a commitment to your future self.`,
        category: 'goals-acknowledgment',
        proactive: false,
        oneTime: true,
      });
    }

    // =========================================================================
    // CROSS-TEAM COORDINATION
    // =========================================================================

    // Ferni → All: Overall health check
    const overallHealthy =
      status.habitHealth.atRiskCount === 0 &&
      status.financialHealth.budgetUsedPercent < 80 &&
      !status.financialHealth.recentStressTriggers;

    if (overallHealthy && status.habitHealth.activeHabits > 0) {
      addCrossPersonaInsight(userId, {
        source: 'ferni',
        target: 'all',
        priority: 'low',
        content: status.financialHealth.hasBudget
          ? `Things are looking balanced across the board. Habits are on track, spending is mindful. Keep going!`
          : `Your habits are on track right now. Keep going!`,
        category: 'overall-wellness',
        proactive: false,
        oneTime: true,
      });
    }

    // Nayan → All: Wisdom opportunity (when there's activity to reflect on)
    if (status.habitHealth.totalStreakDays > 0 || status.goalStatus.activeGoals > 0) {
      addCrossPersonaInsight(userId, {
        source: 'nayan',
        target: 'all',
        priority: 'low',
        content: `You're building something meaningful here. Take a moment to notice how far you've come.`,
        category: 'wisdom-reflection',
        proactive: false,
        oneTime: true,
      });
    }

    // =========================================================================
    // SUPERHUMAN SERVICE INSIGHTS (Better Than Human)
    // =========================================================================
    await scanSuperhumanInsights(userId);

    log.debug({ userId }, '🔍 Cross-persona insight scan complete');
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Error scanning for cross-persona insights');
  }
}

/**
 * Scan superhuman services for insights that should surface to the team
 * These are the "Better Than Human" capabilities that no friend could provide.
 */
async function scanSuperhumanInsights(userId: string): Promise<void> {
  try {
    // Run superhuman scans in parallel
    const [commitments, burnout, dormantDreams, upcomingDates] = await Promise.all([
      safeCall(async () => loadUserCommitments(userId)),
      safeCall(async () => assessBurnoutRisk(userId)),
      safeCall(async () => findDormantDreams(userId)),
      safeCall(async () => findUpcomingDates(userId, 14)), // Next 2 weeks
    ]);

    // =========================================================================
    // COMMITMENT KEEPER INSIGHTS (Ferni keeps promises)
    // =========================================================================
    if (commitments && commitments.length > 0) {
      const activeCommitments = commitments.filter((c: Commitment) => c.status === 'active');
      const overdueCommitments = activeCommitments.filter(
        (c: Commitment) => c.followUpAfter && c.followUpAfter < Date.now()
      );

      if (overdueCommitments.length > 0) {
        addCrossPersonaInsight(userId, {
          source: 'ferni',
          target: 'all',
          priority: 'high',
          content: `You mentioned ${overdueCommitments.length > 1 ? 'some things' : 'something'} you wanted to do: "${overdueCommitments[0].summary}". Just checking in - no pressure.`,
          category: 'commitment-followup',
          proactive: true,
          oneTime: true,
        });
      }

      if (activeCommitments.length >= 3) {
        addCrossPersonaInsight(userId, {
          source: 'ferni',
          target: 'maya',
          priority: 'normal',
          content: `${activeCommitments.length} active commitments right now. Might be worth helping prioritize or let some go.`,
          category: 'commitment-load',
          proactive: false,
          oneTime: true,
        });
      }
    }

    // =========================================================================
    // CAPACITY GUARDIAN INSIGHTS (Prevent burnout)
    // =========================================================================
    if (burnout) {
      const assessment = burnout as BurnoutAssessment;
      if (assessment.risk === 'high' || assessment.risk === 'critical') {
        const signalDescriptions =
          assessment.factors?.map((f) => f.factor).join(', ') || 'exhaustion patterns';
        addCrossPersonaInsight(userId, {
          source: 'system',
          target: 'all',
          priority: 'critical',
          content: `⚠️ Burnout signals detected: ${signalDescriptions}. Gentle care needed.`,
          category: 'burnout-warning',
          proactive: true,
          oneTime: true,
        });
      } else if (assessment.risk === 'moderate') {
        addCrossPersonaInsight(userId, {
          source: 'maya',
          target: 'all',
          priority: 'high',
          content: `Some signs of depletion showing up. A rest day or lighter load might help.`,
          category: 'capacity-warning',
          proactive: true,
          oneTime: true,
        });
      }
    }

    // =========================================================================
    // DREAM KEEPER INSIGHTS (Don't let dreams fade)
    // =========================================================================
    if (dormantDreams && dormantDreams.length > 0) {
      // dormantDreams is DreamReminder[] from findDormantDreams
      const topReminder = dormantDreams[0];
      addCrossPersonaInsight(userId, {
        source: 'nayan',
        target: 'all',
        priority: 'normal',
        content: `Remember when you talked about "${topReminder.dreamTitle}"? That dream hasn't gone away. When you're ready...`,
        category: 'dormant-dream',
        proactive: false,
        oneTime: true,
      });
    }

    // =========================================================================
    // SEASONAL AWARENESS INSIGHTS (Remember important dates)
    // =========================================================================
    if (upcomingDates && upcomingDates.length > 0) {
      // upcomingDates is Array<{ date: PersonalDate; daysUntil: number }>
      const highPriority = upcomingDates.filter((entry) => entry.date.importance > 0.8);

      if (highPriority.length > 0) {
        const nextEntry = highPriority[0];
        const dateStr = `${nextEntry.date.month}/${nextEntry.date.day}`;
        addCrossPersonaInsight(userId, {
          source: 'jordan',
          target: 'all',
          priority: 'high',
          content: `${nextEntry.date.name} is coming up on ${dateStr} (in ${nextEntry.daysUntil} days). Want help preparing?`,
          category: 'upcoming-date',
          proactive: true,
          oneTime: true,
        });
      }
    }
  } catch (error) {
    log.debug({ error: String(error), userId }, 'Superhuman insights scan had issues (non-fatal)');
  }
}

/**
 * Safely call an async function, returning null on failure
 */
async function safeCall<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch {
    return null;
  }
}

// ============================================================================
// INSIGHT BRIEFING FOR HANDOFFS
// ============================================================================

/**
 * Build a complete insight briefing for a persona during handoff. `fresh` (the app's
 * routes) reads the stored insights now and throws when that read fails.
 */
export async function buildInsightBriefingForHandoff(
  userId: string,
  targetPersonaId: string,
  options: { fresh?: boolean } = {}
): Promise<InsightBriefing> {
  await loadInsightsFromPersistence(userId, options.fresh);

  clearExpiredInsights(userId);
  await scanForCrossPersonaInsights(userId);

  const incomingInsights = await rememberedTeamInsights(
    userId,
    getInsightsForPersonaRaw(userId, targetPersonaId)
  );
  const teamStatus = await generateTeamStatus(userId);
  const proactiveDiscoveries: string[] = [];
  // High-priority proactive notes (the app's team panel lists them: insight-wire-format.ts)
  const proactiveNotes = await rememberedTeamInsights(
    userId,
    getProactiveInsights(userId).filter((i) => i.priority === 'high' || i.priority === 'critical')
  );
  for (const insight of proactiveNotes)
    proactiveDiscoveries.push(`From ${insight.source}: ${insight.content}`);

  // Add status-based discoveries
  if (teamStatus.habitHealth.keystoneActive) {
    proactiveDiscoveries.push('Keystone habit driving momentum - foundation is solid');
  }
  if (teamStatus.goalStatus.nearingCompletion > 0) {
    proactiveDiscoveries.push(
      `${teamStatus.goalStatus.nearingCompletion} goal(s) close to completion - celebration opportunity`
    );
  }
  if (teamStatus.goalStatus.activeGoals > 0 && !teamStatus.financialHealth.savingsOnTrack) {
    proactiveDiscoveries.push('Savings may need attention - some goals falling behind timeline');
  }

  // Stored copies of one note (saved hourly before isRecentDuplicate compared words) count once
  return {
    incomingInsights,
    teamStatus,
    proactiveDiscoveries: [...new Set(proactiveDiscoveries)],
    proactiveNotes,
  };
}

/**
 * Format insight briefing as prompt injection
 */
export function formatInsightBriefingForPrompt(briefing: InsightBriefing): string {
  const lines: string[] = [];

  lines.push('[CROSS-TEAM BRIEFING]');

  // Team status summary
  lines.push('\n=== TEAM STATUS ===');
  const { teamStatus } = briefing;
  lines.push(
    `• Habits: ${teamStatus.habitHealth.activeHabits} active, ${teamStatus.habitHealth.totalStreakDays} streak days, ` +
      `keystone ${teamStatus.habitHealth.keystoneActive ? '✅' : '❌'}`
  );
  lines.push(
    `• Goals: ${teamStatus.goalStatus.activeGoals} active, ${teamStatus.goalStatus.nearingCompletion} near completion, ` +
      `$${teamStatus.goalStatus.totalSaved.toLocaleString()} saved`
  );
  lines.push(
    `• Budget: ${teamStatus.financialHealth.hasBudget ? `${teamStatus.financialHealth.budgetUsedPercent}% used` : 'none set'}, ` +
      `${teamStatus.financialHealth.recentStressTriggers} stress triggers recently`
  );

  // Incoming insights from other personas
  if (briefing.incomingInsights.length > 0) {
    lines.push('\n=== INSIGHTS FROM TEAM ===');
    for (const insight of briefing.incomingInsights) {
      const priorityEmoji =
        insight.priority === 'critical'
          ? '🚨'
          : insight.priority === 'high'
            ? '⚡'
            : insight.priority === 'normal'
              ? '💡'
              : '📝';
      lines.push(`${priorityEmoji} [${insight.source}]: ${insight.content}`);
    }
  }

  // Proactive discoveries
  if (briefing.proactiveDiscoveries.length > 0) {
    lines.push('\n=== PROACTIVE DISCOVERIES ===');
    for (const discovery of briefing.proactiveDiscoveries.slice(0, 3)) {
      lines.push(`• ${discovery}`);
    }
  }

  return lines.join('\n');
}

// ============================================================================
// HELPERS
// ============================================================================

function normalizePersonaId(personaId: string): InsightSource {
  const normalized = personaId.toLowerCase();

  if (normalized.includes('peter')) return 'peter';
  if (normalized.includes('maya')) return 'maya';
  if (normalized.includes('jordan')) return 'jordan';
  if (normalized.includes('nayan')) return 'nayan';
  if (normalized.includes('ferni')) return 'ferni';

  return 'ferni'; // Default to coordinator
}

// ============================================================================
// BACKWARDS COMPATIBILITY EXPORTS: the names existing callers expect
// ============================================================================

type CrossPersonaInsightId =
  InsightSource | 'alex-chen' | 'nayan-patel' | 'maya-santos' | 'peter-john' | 'jordan-taylor';
export type { CrossPersonaInsightId as PersonaId };
/**
 * Record an insight (legacy API - flexible arguments)
 */
export function recordInsight(
  userId: string,
  source: string,
  contentOrOptions:
    | string
    | {
        category?: string;
        content: string;
        summary?: string;
        confidence?: number;
        priority?: string;
        evidence?: string;
        expiresInDays?: number;
        surfaceInNextConversation?: boolean;
      }
): CrossPersonaInsight {
  if (typeof contentOrOptions === 'string') {
    // Simple 3-arg call: (userId, source, content)
    return addCrossPersonaInsight(userId, {
      source: normalizePersonaId(source),
      target: 'all',
      content: contentOrOptions,
      priority: 'normal',
      category: 'general',
      proactive: false,
      oneTime: false,
    });
  }

  // Object call: (userId, source, { content, category, priority, ... })
  const opts = contentOrOptions;
  return addCrossPersonaInsight(userId, {
    source: normalizePersonaId(source),
    target: 'all',
    content: opts.content,
    priority: (opts.priority as InsightPriority) || 'normal',
    category: opts.category || 'general',
    proactive: opts.surfaceInNextConversation || false,
    oneTime: false,
    metadata: {
      summary: opts.summary,
      confidence: opts.confidence,
      evidence: opts.evidence,
      expiresInDays: opts.expiresInDays,
    },
  });
}

/**
 * Load insights for a user from persistence and scan for new ones
 */
export async function loadInsights(userId: string): Promise<void> {
  await loadInsightsFromPersistence(userId);
  clearExpiredInsights(userId);
  await scanForCrossPersonaInsights(userId);
}

/**
 * Surface insight item - wrapper type for backwards compatibility
 */
interface SurfaceInsightItem {
  insight: {
    id: string;
    category: string;
    summary: string;
    sourcePersona: string;
  };
  relevanceScore: number;
}

/**
 * Get insights to surface (legacy API - returns wrapped items with old shape)
 */
export function getInsightsToSurface(
  userId: string,
  personaId?: string,
  _limit?: number
): SurfaceInsightItem[] {
  let insights: CrossPersonaInsight[];
  if (personaId) {
    insights = getInsightsForPersonaRaw(userId, personaId);
  } else {
    insights = getProactiveInsights(userId);
  }

  // Wrap in expected legacy format
  return insights.map((insight) => ({
    insight: {
      id: insight.id,
      category: insight.category,
      summary: insight.content,
      sourcePersona: insight.source,
    },
    relevanceScore:
      insight.priority === 'critical'
        ? 1.0
        : insight.priority === 'high'
          ? 0.8
          : insight.priority === 'normal'
            ? 0.6
            : 0.4,
  }));
}

/** Acknowledge an insight: the app hides it, and the insight itself is kept (legacy API). */
export async function acknowledgeInsight(
  userId: string,
  insightId: string,
  _personaId?: string
): Promise<void> {
  await applyChange(userId, insightChanges.hide(insightId, Date.now()));
}

/** The app showed the insight as a toast: it stays in the app's team panel (issue 3945). */
export async function markInsightToasted(userId: string, insightId: string): Promise<void> {
  await applyChange(userId, insightChanges.toast(insightId, Date.now()));
}

/**
 * Build insight context for injection (legacy API - takes options)
 */
export function buildInsightContext(
  userId: string,
  personaId: string,
  _options?: { maxInsights?: number }
): string {
  // Synchronous version - won't have fresh insights but avoids async issues
  clearExpiredInsights(userId);
  const insights = getInsightsForPersonaRaw(userId, personaId);

  if (insights.length === 0) {
    return '';
  }

  const lines: string[] = ['[CROSS-TEAM INSIGHTS]'];
  for (const insight of insights.slice(0, _options?.maxInsights || 5)) {
    const priorityEmoji =
      insight.priority === 'critical'
        ? '🚨'
        : insight.priority === 'high'
          ? '⚡'
          : insight.priority === 'normal'
            ? '💡'
            : '📝';
    lines.push(`${priorityEmoji} [${insight.source}]: ${insight.content}`);
  }

  return lines.join('\n');
}

// ============================================================================
// DEFAULT EXPORT
// ============================================================================

export default {
  // New API
  addCrossPersonaInsight,
  getInsightsForPersona,
  getProactiveInsights,
  consumeInsight,
  clearExpiredInsights,
  generateTeamStatus,
  scanForCrossPersonaInsights,
  buildInsightBriefingForHandoff,
  formatInsightBriefingForPrompt,
  // Backwards compatibility
  recordInsight,
  loadInsights,
  getInsightsToSurface,
  acknowledgeInsight,
  buildInsightContext,
};
