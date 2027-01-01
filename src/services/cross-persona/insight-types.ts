/**
 * Shared types and pure priority/persona helpers for Cross-Persona Insights.
 *
 * @module services/cross-persona/insight-types
 */

import type { FinancialHealth } from './financial-health-status.js';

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

export type NewCrossPersonaInsight = Omit<CrossPersonaInsight, 'id' | 'createdAt' | 'expiresAt'>;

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

/** Options for getInsightsForPersona (legacy API support) */
export interface GetInsightsOptions {
  includeAcknowledged?: boolean;
  maxAge?: number;
  minConfidence?: number;
}

/** Surface insight item - wrapper type for backwards compatibility */
export interface SurfaceInsightItem {
  insight: {
    id: string;
    category: string;
    summary: string;
    sourcePersona: string;
  };
  relevanceScore: number;
}

export type CrossPersonaInsightId =
  InsightSource | 'alex-chen' | 'nayan-patel' | 'maya-santos' | 'peter-john' | 'jordan-taylor';

function priorityToRelevanceScore(priority: InsightPriority): number {
  if (priority === 'critical') return 1.0;
  if (priority === 'high') return 0.8;
  if (priority === 'normal') return 0.6;
  return 0.4;
}

export function priorityToEmoji(priority: InsightPriority): string {
  if (priority === 'critical') return '🚨';
  if (priority === 'high') return '⚡';
  if (priority === 'normal') return '💡';
  return '📝';
}

export function toSurfaceInsightItem(insight: CrossPersonaInsight): SurfaceInsightItem {
  return {
    insight: {
      id: insight.id,
      category: insight.category,
      summary: insight.content,
      sourcePersona: insight.source,
    },
    relevanceScore: priorityToRelevanceScore(insight.priority),
  };
}

export function normalizePersonaId(personaId: string): InsightSource {
  const normalized = personaId.toLowerCase();
  if (normalized.includes('peter')) return 'peter';
  if (normalized.includes('maya')) return 'maya';
  if (normalized.includes('jordan')) return 'jordan';
  if (normalized.includes('nayan')) return 'nayan';
  if (normalized.includes('ferni')) return 'ferni';
  return 'ferni';
}
