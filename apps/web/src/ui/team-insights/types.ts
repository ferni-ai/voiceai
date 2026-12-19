/**
 * Team Insights Types
 *
 * Shared state, API, WebSocket, and CSS token types for team-insights.ui.ts
 * and its sibling modules.
 *
 * @module team-insights/types
 */

import type { TeamInsight } from '../../types/team-insight.js';

export interface TeamStatus {
  financialHealth: { budgetOnTrack: boolean; savingsProgress: number };
  habitHealth: { activeHabits: number; totalStreakDays: number; keystoneActive: boolean };
  goalHealth: { activeGoals: number; nearingCompletion: number };
  emotionalContext: string;
  topConcern: string | null;
}

export interface TeamInsightsPanelState {
  isOpen: boolean;
  insights: TeamInsight[];
  discoveries: TeamInsight[];
  teamStatus: TeamStatus | null;
  isLoading: boolean;
  error: string | null;
  lastUpdated: number | null;
  hasNewInsights: boolean;
}

export interface TeamInsightsResponse {
  insights: TeamInsight[];
  discoveries: TeamInsight[];
  teamStatus: TeamStatus;
}

export interface WebSocketMessage {
  type: 'event' | 'state' | 'heartbeat' | 'pong';
  event?: {
    type: 'new_insight' | 'insight_updated' | 'insight_removed';
    insight: unknown;
  };
  insights?: unknown;
  teamStatus?: TeamStatus;
  timestamp?: string;
}

export interface PersonaStyleEntry {
  color: string;
  icon: string;
}

export interface TeamInsightsCssTokens {
  c1: string;
  c2: string;
  c3: string;
  c4: string;
  c5: string;
  c6: string;
  c7: string;
  c8: string;
  c9: string;
  c10: string;
  c11: string;
  c12: string;
  c13: string;
  c14: string;
  c15: string;
  c16: string;
  c17: string;
  c18: string;
  c19: string;
  c20: string;
  c21: string;
  c22: string;
  c23: string;
  s1: string;
  s2: string;
  s3: string;
  d1: string;
  d2: string;
  d3: string;
  d4: string;
  d5: string;
  d6: string;
  f1: string;
  f2: string;
  f3: string;
  f4: string;
  f5: string;
  f6: string;
  f7: string;
}
