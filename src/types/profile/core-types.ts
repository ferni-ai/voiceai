/**
 * User Profile Core & Voice Memory Types
 *
 * Voice recognition sketches, communication style, emotional patterns,
 * key moments, shared stories, and conversation summaries.
 *
 * @module types/profile/core-types
 */

import type { InsideJokeRef } from './inside-joke.js';

/**
 * Voice sketch - compact representation of voice characteristics
 * Used for "Your voice sounds familiar" recognition across devices
 */
export interface VoiceSketch {
  // Pitch characteristics (in Hz)
  pitchMean: number; // Average fundamental frequency
  pitchMin: number; // Lowest pitch observed
  pitchMax: number; // Highest pitch observed
  pitchStdDev: number; // How much pitch varies

  // Timing characteristics
  speakingRateMean: number; // Average syllables per second (estimated)
  pauseFrequency: number; // How often they pause (pauses per minute)
  avgPauseDuration: number; // Average pause length (ms)

  // Spectral characteristics (voice "color")
  spectralCentroidMean: number; // Brightness of voice
  spectralCentroidStdDev: number;
  spectralRolloffMean: number; // High frequency content

  // Energy characteristics
  energyMean: number; // Average loudness
  energyStdDev: number; // Dynamic range

  // Metadata
  samplesAnalyzed: number; // How many audio chunks contributed
  totalDurationMs: number; // Total speech analyzed
  confidence: number; // 0-1, how reliable is this sketch
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Communication style learned from user interactions
 */
export type CommunicationStyle = 'formal' | 'casual' | 'playful' | 'mixed';

/**
 * User's preferred speaking pace (words per minute buckets)
 */
export type SpeakingPace = 'slow' | 'moderate' | 'fast';

/**
 * Emotional patterns observed over time
 */
export interface EmotionalPattern {
  timestamp: Date;
  emotion: string;
  intensity: number; // 0-1
  context?: string;
  trigger?: string;
}

/**
 * Important moments from conversations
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

/** Conversation summary for long-term memory */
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
