/**
 * Shared Core Profile Types
 *
 * Single source of truth for voice sketch, communication, relationship,
 * and conversation summary types shared between `user-profile.ts` and the
 * `src/types/profile/*` domain aggregates.
 *
 * @module types/profile/shared-core-types
 */

import type { InsideJokeRef } from './inside-joke.js';

/**
 * Voice sketch - compact representation of voice characteristics
 * Used for "Your voice sounds familiar" recognition across devices
 */
export interface VoiceSketch {
  // Pitch characteristics (in Hz)
  pitchMean: number;
  pitchMin: number;
  pitchMax: number;
  pitchStdDev: number;

  // Timing characteristics
  speakingRateMean: number;
  pauseFrequency: number;
  avgPauseDuration: number;

  // Spectral characteristics (voice "color")
  spectralCentroidMean: number;
  spectralCentroidStdDev: number;
  spectralRolloffMean: number;

  // Energy characteristics
  energyMean: number;
  energyStdDev: number;

  // Metadata
  samplesAnalyzed: number;
  totalDurationMs: number;
  confidence: number;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Communication style learned from user interactions
 */
export type CommunicationStyle = 'formal' | 'casual' | 'playful' | 'mixed';

/**
 * User's preferred speaking pace
 */
export type SpeakingPace = 'slow' | 'moderate' | 'fast';

/**
 * Family member mentioned by user
 */
export interface FamilyMember {
  relationship: string; // e.g., "daughter", "spouse", "father"
  name?: string;
  mentionedTopics?: string[]; // e.g., ["college fund", "wedding"]
  lastMentioned?: Date;
}

/**
 * Emotional pattern observed over conversations
 */
export interface EmotionalPattern {
  timestamp: Date;
  emotion: string;
  intensity: number; // 0-1
  context?: string;
  trigger?: string;
}

/**
 * Important moment from conversations (for relationship continuity)
 */
export interface KeyMoment {
  id: string;
  timestamp: Date;
  type:
    'shared_vulnerability' | 'breakthrough' | 'milestone' | 'concern' | 'celebration' | 'decision';
  summary: string;
  emotionalWeight: 'light' | 'medium' | 'heavy';
  topics: string[];
  followUpNeeded?: boolean;
  followUpDate?: Date;
}

/**
 * Story that Jack has shared with this user
 */
export interface SharedStory {
  storyId: string;
  theme: string;
  sharedAt: Date;
  userReaction?: 'positive' | 'neutral' | 'moved' | 'curious';
  context: string;
}

/**
 * Conversation summary for long-term memory
 */
export interface ConversationSummary {
  id: string;
  sessionId: string;
  timestamp: Date;
  duration: number; // in seconds
  turnCount: number;

  // Content
  mainTopics: string[];
  keyPoints: string[];
  emotionalArc: string; // e.g., "started anxious, ended hopeful"

  // Outcomes
  decisionsReached?: string[];
  questionsRemaining?: string[];
  followUpItems?: string[];
  /** Bits that were genuinely funny between the caller and Ferni in this call. */
  insideJokes?: InsideJokeRef[];
  assistantRaisedItems?: string[]; // only Ferni or a teammate said these: never theirs
  callerProvenance?: number; // items checked against the caller's lines (caller-assertions.ts)
  embedding?: number[]; // for semantic search
}

/**
 * Relationship stages with a specific persona
 * Different from global relationship - tracks depth with EACH team member
 */
export type PersonaRelationshipStage =
  | 'stranger' // First 1-2 interactions
  | 'acquaintance' // Getting to know (3-5 interactions)
  | 'friend' // Comfortable relationship (6+ interactions, shared moments)
  | 'trusted_advisor'; // Deep relationship (many interactions, vulnerability shared)

/**
 * Detailed relationship data for a specific persona
 */
export interface PerPersonaRelationshipData {
  /** Total conversation count with this persona */
  conversationCount: number;

  /** Total minutes talked (estimated) */
  totalMinutes: number;

  /** Key moments shared with this persona */
  keyMoments: Array<{
    type: 'breakthrough' | 'vulnerability' | 'celebration' | 'support' | 'humor';
    summary: string;
    timestamp: Date;
  }>;

  /** Stories this persona has told the user */
  storiesTold: string[];

  /** Vulnerability moments shared with this persona */
  vulnerabilityCount: number;

  /** Topics frequently discussed with this persona */
  frequentTopics: string[];

  /** Last interaction timestamp */
  lastInteraction?: Date;

  /** First interaction timestamp */
  firstInteraction?: Date;
}
