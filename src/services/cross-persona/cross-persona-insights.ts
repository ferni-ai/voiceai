/**
 * Cross-Persona Insights Service
 *
 * Thin stateful coordinator enabling personas to share insights during handoffs
 * or proactively during conversations. Pure derivation rules, shared types, and
 * prompt formatters live in sibling modules (`insight-types.ts`,
 * `insight-scanners.ts`, `insight-briefing-formatter.ts`).
 *
 * @module services/cross-persona-insights
 */

import { getFirestoreDb } from '../../utils/firestore-utils.js';
import { createLogger } from '../../utils/safe-logger.js';
import { getInsightsBroadcast } from '../communication/insights-broadcast.js';
import { getFinancialStore } from '../stores/financial-store.js';
import { getProductivityStore } from '../stores/productivity-store.js';
import { computeFinancialHealth, emptyFinancialHealth } from './financial-health-status.js';
import {
  buildProactiveDiscoveries,
  formatInsightBriefingForPrompt,
  formatInsightContextLines,
} from './insight-briefing-formatter.js';
import { deriveTeamStatusInsights } from './insight-scanners.js';
import {
  deriveSuperhumanInsights,
  fetchSuperhumanInsightInputs,
} from './superhuman-insight-scanners.js';
import {
  changeStoredInsights,
  insightChanges,
  isRecentDuplicate,
  readStoredInsights,
  type InsightChange,
} from './insight-store.js';
import {
  normalizePersonaId,
  toSurfaceInsightItem,
  type CrossPersonaInsight,
  type CrossPersonaInsightId,
  type GetInsightsOptions,
  type InsightBriefing,
  type InsightPriority,
  type InsightSource,
  type InsightTarget,
  type SurfaceInsightItem,
  type TeamStatusSummary,
} from './insight-types.js';
import { filterTeamInsightsInProcess, rememberedTeamInsights } from './remembered-team-insights.js';

export type {
  CrossPersonaInsight,
  InsightBriefing,
  InsightPriority,
  InsightSource,
  InsightTarget,
  TeamStatusSummary,
  CrossPersonaInsightId as PersonaId,
};
export { formatInsightBriefingForPrompt };

const log = createLogger({ module: 'cross-persona-insights' });

const userInsightsCache = new Map<string, CrossPersonaInsight[]>();
const readAt = new Map<string, number>();
const reading = new Map<string, Promise<void>>();
const READ_TTL_MS = 30_000;

function getInsightsForUser(userId: string): CrossPersonaInsight[] {
  const existing = userInsightsCache.get(userId);
  if (existing !== undefined) return existing;
  const fresh: CrossPersonaInsight[] = [];
  userInsightsCache.set(userId, fresh);
  return fresh;
}

async function loadInsightsFromPersistence(userId: string, fresh = false): Promise<void> {
  if (!fresh && Date.now() - (readAt.get(userId) ?? 0) < READ_TTL_MS) return;
  if (!fresh && reading.has(userId)) return reading.get(userId);
  const read = readStoredInsights(getFirestoreDb(), userId).then((stored) => {
    const now = Date.now();
    if (stored) {
      userInsightsCache.set(
        userId,
        stored.filter((i) => i.expiresAt > now)
      );
    }
    readAt.set(userId, now);
  });
  if (!fresh) {
    reading.set(
      userId,
      read.catch(() => undefined)
    );
  }
  try {
    await read;
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Failed to load insights from persistence');
    if (fresh) throw error;
  } finally {
    if (!fresh) reading.delete(userId);
  }
}

async function applyChange(userId: string, change: InsightChange, bg = false): Promise<void> {
  userInsightsCache.set(userId, change(getInsightsForUser(userId)));
  await changeStoredInsights(getFirestoreDb(), userId, change, { background: bg });
}
const logged = (): void => undefined;

/** Add an insight to be shared with another persona. */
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

  const now = Date.now();
  const fullInsight: CrossPersonaInsight = {
    ...insight,
    id: `insight_${now}_${Math.random().toString(36).slice(2, 9)}`,
    createdAt: now,
    expiresAt: now + 24 * 60 * 60 * 1000,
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

  if (insight.priority === 'high' || insight.priority === 'critical' || insight.proactive) {
    getInsightsBroadcast().publishInsight(userId, fullInsight);
  }
  return fullInsight;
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
  const maxAgeMs =
    typeof options?.maxAge === 'number' && options.maxAge > 0
      ? options.maxAge * 24 * 60 * 60 * 1000
      : Infinity;
  const filtered = filterTeamInsightsInProcess(
    userId,
    insights.filter(
      (i) =>
        i.expiresAt > now &&
        (i.target === normalizedPersona || i.target === 'all') &&
        now - i.createdAt <= maxAgeMs
    )
  );
  return filtered.map(toSurfaceInsightItem);
}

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

/** Get proactive insights that should be surfaced. */
export function getProactiveInsights(userId: string): CrossPersonaInsight[] {
  const now = Date.now();
  return filterTeamInsightsInProcess(
    userId,
    getInsightsForUser(userId).filter((i) => i.expiresAt > now && i.proactive)
  );
}

/** Mark an insight as consumed (for one-time insights). */
export function consumeInsight(userId: string, insightId: string): void {
  const insight = getInsightsForUser(userId).find((i) => i.id === insightId);
  if (insight?.oneTime) {
    void applyChange(userId, insightChanges.remove(insightId), true).catch(logged);
    log.debug({ userId, insightId }, '🗑️ One-time insight consumed');
  }
}

/** Clear expired insights. */
export function clearExpiredInsights(userId: string): number {
  const now = Date.now();
  const removed = getInsightsForUser(userId).filter((i) => i.expiresAt <= now).length;
  if (removed > 0) {
    void applyChange(userId, insightChanges.dropExpired(now), true).catch(logged);
    log.debug({ userId, removed }, '🧹 Expired insights cleared');
  }
  return removed;
}

/** Generate a cross-team status summary for any persona. */
export async function generateTeamStatus(userId: string): Promise<TeamStatusSummary> {
  const status: TeamStatusSummary = {
    habitHealth: { activeHabits: 0, totalStreakDays: 0, keystoneActive: false, atRiskCount: 0 },
    goalStatus: { activeGoals: 0, nearingCompletion: 0, totalSaved: 0 },
    financialHealth: emptyFinancialHealth(),
  };

  try {
    const productivityStore = getProductivityStore();
    const userData = productivityStore.getFullUserData(userId);
    const activeHabits = (userData.enhancedHabits ?? []).filter((h) => h.isActive && !h.isPaused);

    status.habitHealth.activeHabits = activeHabits.length;
    status.habitHealth.totalStreakDays = activeHabits.reduce((sum, h) => sum + h.currentStreak, 0);
    status.habitHealth.keystoneActive = activeHabits.some(
      (h) => h.isKeystone && h.currentStreak >= 7
    );
    status.habitHealth.atRiskCount = activeHabits.filter(
      (h) => h.longestStreak >= 7 && h.currentStreak <= 1
    ).length;

    const financialStore = getFinancialStore();
    await financialStore.loadUserData(userId);
    const goals = financialStore.getActiveSavingsGoals(userId);

    status.goalStatus.activeGoals = goals.length;
    status.goalStatus.nearingCompletion = goals.filter(
      (g) => g.currentAmount / g.targetAmount >= 0.8
    ).length;
    status.goalStatus.totalSaved = goals.reduce((sum, g) => sum + g.currentAmount, 0);
    status.financialHealth = computeFinancialHealth(financialStore, userId, goals);
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Could not generate full team status');
  }

  return status;
}

/** Scan for cross-persona insights that should be generated. */
export async function scanForCrossPersonaInsights(userId: string): Promise<void> {
  try {
    const status = await generateTeamStatus(userId);
    for (const insight of deriveTeamStatusInsights(status)) {
      addCrossPersonaInsight(userId, insight);
    }

    try {
      const inputs = await fetchSuperhumanInsightInputs(userId);
      for (const insight of deriveSuperhumanInsights(inputs, Date.now())) {
        addCrossPersonaInsight(userId, insight);
      }
    } catch (error) {
      log.debug(
        { error: String(error), userId },
        'Superhuman insights scan had issues (non-fatal)'
      );
    }

    log.debug({ userId }, '🔍 Cross-persona insight scan complete');
  } catch (error) {
    log.warn({ error: String(error), userId }, 'Error scanning for cross-persona insights');
  }
}

/** Build a complete insight briefing for a persona during handoff. */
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
  const proactiveNotes = await rememberedTeamInsights(
    userId,
    getProactiveInsights(userId).filter((i) => i.priority === 'high' || i.priority === 'critical')
  );

  return {
    incomingInsights,
    teamStatus,
    proactiveDiscoveries: buildProactiveDiscoveries(teamStatus, proactiveNotes),
    proactiveNotes,
  };
}

/** Record an insight (legacy API - flexible arguments). */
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

/** Load insights for a user from persistence and scan for new ones. */
export async function loadInsights(userId: string): Promise<void> {
  await loadInsightsFromPersistence(userId);
  clearExpiredInsights(userId);
  await scanForCrossPersonaInsights(userId);
}

/** Get insights to surface (legacy API - returns wrapped items with old shape). */
export function getInsightsToSurface(
  userId: string,
  personaId?: string,
  _limit?: number
): SurfaceInsightItem[] {
  const insights = personaId
    ? getInsightsForPersonaRaw(userId, personaId)
    : getProactiveInsights(userId);
  return insights.map(toSurfaceInsightItem);
}

/** Acknowledge an insight: the app hides it, and the insight itself is kept. */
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

/** Build insight context for injection (legacy API - takes options). */
export function buildInsightContext(
  userId: string,
  personaId: string,
  options?: { maxInsights?: number }
): string {
  clearExpiredInsights(userId);
  const insights = getInsightsForPersonaRaw(userId, personaId);
  const maxInsights =
    typeof options?.maxInsights === 'number' && options.maxInsights > 0 ? options.maxInsights : 5;
  return formatInsightContextLines(insights, maxInsights);
}

export default {
  addCrossPersonaInsight,
  getInsightsForPersona,
  getProactiveInsights,
  consumeInsight,
  clearExpiredInsights,
  generateTeamStatus,
  scanForCrossPersonaInsights,
  buildInsightBriefingForHandoff,
  formatInsightBriefingForPrompt,
  recordInsight,
  loadInsights,
  getInsightsToSurface,
  acknowledgeInsight,
  buildInsightContext,
};
