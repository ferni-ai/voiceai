/**
 * Shared types for Cross-Domain Synthesis trigger templates and analytics.
 *
 * @module intelligence/triggers/synthesis-templates/types
 */

import type { LifeContextSnapshot, SynthesisTrigger } from '../life-context-snapshot.js';

export interface TriggerConditionResult {
  matches: boolean;
  confidence: number;
  reasoning: string;
}

export interface TriggerTemplate {
  id: string;
  category: SynthesisTrigger['category'];
  priority: SynthesisTrigger['priority'];
  condition: (snapshot: LifeContextSnapshot) => TriggerConditionResult;
  suggestedResponses: string[];
  recommendedPersona: string;
  contributingDomains: string[];
}

export interface SynthesisAnalytics {
  totalTriggersGenerated: number;
  byCategory: Record<SynthesisTrigger['category'], number>;
  byPriority: Record<SynthesisTrigger['priority'], number>;
  byPersona: Record<string, number>;
  averageConfidence: number;
  mostCommonTriggers: Array<{ id: string; count: number }>;
}
