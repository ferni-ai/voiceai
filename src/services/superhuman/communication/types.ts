/**
 * Communication Intelligence Engine: Core Domain Types.
 */

export type AssertivenessLevel = 'passive' | 'passive_aggressive' | 'assertive' | 'aggressive';
export type FaceType = 'positive' | 'negative';
export type GottmanHorseman = 'criticism' | 'contempt' | 'defensiveness' | 'stonewalling';
export type NVCComponent = 'observation' | 'feeling' | 'need' | 'request';
export type CommunicationStyle = 'direct' | 'indirect' | 'high_context' | 'low_context';

export interface MessageAnalysis {
  id: string;
  userId: string;
  originalMessage: string;
  assertivenessScore: number;
  assertivenessLevel: AssertivenessLevel;
  warmth: number;
  competence: number;
  faceThreat: {
    positive: number;
    negative: number;
    totalThreat: number;
    mitigations: string[];
  };
  predictedResponse: {
    sentiment: number;
    defensiveness: number;
    cooperation: number;
    likelyMisunderstandings: string[];
  };
  suggestions: Array<{
    original: string;
    improved: string;
    rationale: string;
    aspect: 'assertiveness' | 'warmth' | 'face_threat' | 'clarity' | 'nvc';
  }>;
  gottmanPatterns: GottmanHorseman[];
  nvcTranslation?: {
    observation: string;
    feeling: string;
    need: string;
    request: string;
    fullStatement: string;
  };
  analyzedAt: number;
}

export interface RelationshipCommunicationProfile {
  relationshipId: string;
  userId: string;
  personName: string;
  preferredStyle: CommunicationStyle;
  responsiveness: 'fast' | 'moderate' | 'slow';
  escalationTriggers: string[];
  deescalationStrategies: string[];
  horsemenFrequency: Record<GottmanHorseman, number>;
  repairAttemptSuccess: number;
  effectivePhrases: string[];
  phrasesToAvoid: string[];
  communicationHistory: Array<{
    date: number;
    context: string;
    approach: string;
    outcome: 'positive' | 'neutral' | 'negative';
    learning: string;
  }>;
  updatedAt: number;
}

export interface CommunicationIntelligenceProfile {
  userId: string;
  defaultStyle: CommunicationStyle;
  assertivenessBaseline: number;
  warmthBaseline: number;
  overApologizing: boolean;
  hedgingExcessively: boolean;
  indirectCommunication: boolean;
  relationships: Record<string, RelationshipCommunicationProfile>;
  improvements: Array<{
    date: number;
    aspect: string;
    before: string;
    after: string;
  }>;
  updatedAt: number;
}
