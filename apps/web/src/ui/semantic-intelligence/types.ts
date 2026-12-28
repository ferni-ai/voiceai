/**
 * Type definitions for the Semantic Intelligence Panel.
 *
 * @module ui/semantic-intelligence/types
 */

export interface SemanticInsight {
  id: string;
  insight: string;
  context: string;
  priority: 'critical' | 'high' | 'medium' | 'low';
  source: string;
}

export interface OpenLoop {
  id: string;
  type: 'advice' | 'intention' | 'event' | 'question';
  content: string;
  context: string;
  created: string;
  status: string;
}

export interface Commitment {
  id: string;
  type: 'remember' | 'check_back' | 'avoid' | 'follow_up';
  content: string;
  created: string;
  status: string;
}

export interface RelationshipSummary {
  totalPeople: number;
  topSupporter?: string;
  energyDrainer?: string;
  mostMentioned?: string;
}

export interface TemporalContext {
  bestTimeOfDay?: string;
  currentEnergy?: string;
  seasonalPattern?: string;
}

export interface BehavioralContext {
  sabotagePatterns: Array<{ pattern: string; frequency: number }>;
  emotionalBaseline: { dominantEmotion: string; stability: number };
}

export interface CoachingContext {
  learningStyle?: string;
  bestApproach?: string;
  resistanceTopics: string[];
}

export interface SelfAwarenessContext {
  blindSpots: Array<{ area: string; evidence: string }>;
  valuesMisalignment: Array<{ value: string; behavior: string }>;
}

export interface DeepAnalysisInsight {
  observation: string;
  significance: string;
  confidence: number;
  evidence: string[];
  surfacingContext: 'proactive' | 'when_relevant' | 'crisis_only';
}

export interface DeepAnalysisHypothesis {
  prediction: string;
  reasoning: string;
  probability: number;
  timeframe: 'immediate' | 'this_week' | 'this_month' | 'eventual';
  testableSignals: string[];
}

export interface DeepAnalysisOutreach {
  message: string;
  timing: 'morning' | 'afternoon' | 'evening' | 'specific_trigger';
  rationale: string;
  priority: number;
}

export interface DeepAnalysisResult {
  hasAnalysis: boolean;
  analysisId?: string;
  analysisTimestamp?: string;
  insights: DeepAnalysisInsight[];
  hypotheses: DeepAnalysisHypothesis[];
  outreachSuggestions: DeepAnalysisOutreach[];
  coachingGuidance: string[];
}

export type TabId =
  | 'insights'
  | 'loops'
  | 'commitments'
  | 'relationships'
  | 'patterns'
  | 'coaching'
  | 'awareness'
  | 'deepanalysis';

export interface TeaserConfig {
  icon: string;
  title: string;
  description: string;
  previewItems: Array<{ icon: string; text: string }>;
  daysRequired: number;
}
