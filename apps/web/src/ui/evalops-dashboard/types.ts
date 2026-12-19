/**
 * EvalOps Dashboard Types
 *
 * Shared dashboard state, metrics, and CSS token interfaces for
 * evalops-dashboard.ui.ts and its sibling modules.
 *
 * @module evalops-dashboard/types
 */

export interface PersonaHealth {
  personaId: string;
  score: number;
  voiceConsistency: number;
  status: 'healthy' | 'warning' | 'critical';
  trend: 'improving' | 'stable' | 'declining';
  lastEvaluated: string;
  signatureUsage: number;
  antiPatternViolations: number;
}

export interface ScenarioResult {
  scenarioId: string;
  name: string;
  category: string;
  severity: string;
  passed: boolean;
  score: number;
  lastRun: string;
}

export interface FlaggedResponse {
  id: string;
  personaId: string;
  timestamp: string;
  overallScore: number;
  flagReasons: string[];
  userMessage: string;
  aiResponse: string;
}

export interface EvalConfig {
  enabled: boolean;
  sampleRate: number;
  evaluatorModel: string;
  minPerPersonaPerDay: number;
  maxPerDay: number;
}

export interface DashboardState {
  activeTab: 'overview' | 'personas' | 'scenarios' | 'flagged' | 'config';
  personaHealth: PersonaHealth[];
  scenarioResults: ScenarioResult[];
  flaggedResponses: FlaggedResponse[];
  config: EvalConfig;
  loading: boolean;
  error: string | null;
  lastRefresh: Date | null;
}

export interface EvalOpsCssTokens {
  c1: string;
  c2: string;
  c3: string;
  c4: string;
  c5: string;
  c6: string;
  c7: string;
  c8: string;
  c9: string;
  d1: string;
  f1: string;
  f2: string;
  f3: string;
  f4: string;
  f5: string;
  f6: string;
  f7: string;
  f8: string;
}
