/**
 * Self-Awareness Intelligence types, configuration, and in-memory caches.
 *
 * @module services/superhuman/semantic-intelligence/self-awareness/types
 */

export interface BlindSpot {
  id: string;
  userId: string;
  pattern: string;
  evidence: string[];
  category: 'self_perception' | 'impact_on_others' | 'patterns' | 'avoidance';
  confidence: number;
  occurrences: number;
  surfaced: boolean;
  surfacedAt?: Date;
  userResponse?: 'acknowledged' | 'dismissed' | 'exploring';
  created: Date;
  lastSeen: Date;
}

export interface SelfPerceptionGap {
  id: string;
  userId: string;
  selfStatement: string;
  observedBehavior: string;
  gapDescription: string;
  gapSeverity: number;
  evidence: Array<{
    type: 'self_statement' | 'behavior';
    text: string;
    timestamp: Date;
  }>;
  surfaced: boolean;
  created: Date;
  updated: Date;
}

export interface ValuesBehaviorAlignment {
  userId: string;
  statedValues: Array<{
    value: string;
    statedAt: Date;
    context: string;
  }>;
  alignmentScores: Map<
    string,
    {
      value: string;
      alignedBehaviors: number;
      misalignedBehaviors: number;
      score: number;
      examples: string[];
    }
  >;
  overallAlignment: number;
  lastUpdated: Date;
}

export interface CognitiveDistortionProfile {
  userId: string;
  distortions: Map<
    string,
    {
      count: number;
      recentExamples: string[];
      lastSeen: Date;
    }
  >;
  primaryDistortion?: string;
  reductionTrend: number;
  lastUpdated: Date;
}

export type CognitiveDistortion =
  | 'all_or_nothing'
  | 'catastrophizing'
  | 'mind_reading'
  | 'fortune_telling'
  | 'should_statements'
  | 'personalization'
  | 'overgeneralization'
  | 'mental_filtering'
  | 'discounting_positives'
  | 'emotional_reasoning';

export const SELF_AWARENESS_CONFIG = {
  MIN_EVIDENCE_FOR_BLIND_SPOT: 3,
  MAX_BLIND_SPOTS: 20,
  MIN_GAP_SEVERITY: 0.5,
  VALUE_DECAY_DAYS: 90,
} as const;

export const blindSpotCache = new Map<string, BlindSpot[]>();
export const gapCache = new Map<string, SelfPerceptionGap[]>();
export const valuesCache = new Map<string, ValuesBehaviorAlignment>();
export const distortionCache = new Map<string, CognitiveDistortionProfile>();

export function clearSelfAwarenessCache(userId?: string): void {
  if (userId) {
    blindSpotCache.delete(userId);
    gapCache.delete(userId);
    valuesCache.delete(userId);
    distortionCache.delete(userId);
  } else {
    blindSpotCache.clear();
    gapCache.clear();
    valuesCache.clear();
    distortionCache.clear();
  }
}
