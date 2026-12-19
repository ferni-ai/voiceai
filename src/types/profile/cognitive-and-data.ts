/**
 * User Profile Identity, Productivity, Background & Cognitive Data Types
 *
 * Onboarding, contact info, location, extracted small details, productivity data,
 * background tasks/workflows, and cognitive intelligence structures.
 *
 * @module types/profile/cognitive-and-data
 */

/** Onboarding State (synced across devices) */
export interface UserOnboardingState {
  /** Steps completed */
  completedSteps: Array<'welcome' | 'name' | 'preferences' | 'first_conversation'>;
  /** User's name captured during onboarding */
  userName?: string;
  /** When onboarding started */
  startedAt?: string;
  /** When onboarding completed */
  completedAt?: string;
  /** Whether user has had their first conversation */
  hasHadFirstConversation?: boolean;
}

/** Contact Information (for Alex's communication features) */
export interface UserContactInfo {
  phone?: string; // E.164 format: +15551234567
  email?: string;
  preferredContactMethod?: 'sms' | 'email' | 'call' | 'voice_message';
  timezone?: string; // e.g., 'America/New_York'
  quietHoursStart?: number; // Hour (0-23) when do-not-disturb starts
  quietHoursEnd?: number; // Hour (0-23) when do-not-disturb ends
}

/** 📍 Location (Better than Human - we remember where you are) */
export interface UserLocationInfo {
  city?: string; // e.g., "San Francisco"
  regionCode?: string; // e.g., "CA"
  countryCode?: string; // ISO 3166-1 alpha-2, e.g., "US"
  latitude?: number; // From browser geolocation (precise)
  longitude?: number; // From browser geolocation (precise)
  source: 'browser-gps' | 'manual' | 'ip-geo' | 'timezone' | 'accept-language' | 'default';
  confidence: 'high' | 'medium' | 'low';
  lastUpdated: string; // ISO timestamp
}

/**
 * Small details extracted from conversations (names, places, pets, etc.)
 * Persisted in real-time to prevent data loss on unexpected disconnects.
 * "Better than Human" - We remember every little thing you share.
 */
export interface UserExtractedDetail {
  type:
    'person_name' | 'pet_name' | 'place' | 'company' | 'date' | 'amount' | 'user_name' | 'other';
  value: string;
}

/**
 * Productivity data for daily tools (tasks, bills, habits, etc.)
 * Stored as a nested object for efficient persistence.
 */
export interface UserProductivityData {
  userId: string;
  lastUpdated: Date;
  tasks?: unknown[];
  bills?: unknown[];
  billPayments?: unknown[];
  routines?: unknown[];
  routineCompletions?: unknown[];
  notes?: unknown[];
  journalEntries?: unknown[];
  habits?: unknown[];
  habitLogs?: unknown[];
  shoppingLists?: unknown[];
  medications?: unknown[];
  doseLogs?: unknown[];
  packages?: unknown[];
  savedTrips?: unknown[];
  flightSearches?: unknown[];
  hotelSearches?: unknown[];
}

/**
 * Background tasks, workflows, and scheduled jobs.
 * Enables async operations and multi-step processes.
 */
export interface UserBackgroundData {
  userId: string;
  tasks?: unknown[];
  workflows?: unknown[];
  pendingActions?: unknown[];
  scheduledJobs?: unknown[];
  delegations?: unknown[];
  lastUpdated: Date;
}

/**
 * Cognitive intelligence data for personalized thinking adaptation.
 * Tracks how the user thinks, what approaches work, and cognitive learning.
 */
export interface UserCognitiveIntelligence {
  /** User's detected cognitive style */
  detectedStyle:
    'analytical' | 'emotional' | 'practical' | 'narrative' | 'systematic' | 'intuitive' | 'unknown';

  /** Confidence in style detection (0-1) */
  styleConfidence: number;

  /** When style was last updated */
  styleUpdatedAt: Date;

  /** Effectiveness scores by approach per persona */
  approachEffectiveness: Record<
    string,
    Array<{
      approach:
        'analytical' | 'empathetic' | 'narrative' | 'systematic' | 'pragmatic' | 'intuitive';
      totalScore: number;
      sampleCount: number;
      lastUsed: Date;
    }>
  >;

  /** Topics user has demonstrated expertise in */
  expertiseAreas: string[];

  /** Topics user is learning */
  noviceAreas: string[];

  /** Topics that have been explained (don't re-explain) */
  explainedTopics: Record<
    string,
    {
      personaId: string;
      level: 'introduced' | 'explained' | 'deep_dive';
      lastExplained: Date;
      revisits: number;
    }
  >;

  /** Concepts user has demonstrated understanding of */
  demonstratedUnderstanding: string[];

  /** Cognitive approach preferences by topic */
  topicPreferences: Record<
    string,
    {
      preferredApproach: string;
      confidence: number;
    }
  >;

  /** Total cognitive interactions tracked */
  totalInteractions: number;

  /** Per-persona cognitive relationship data */
  perPersonaCognitiveData?: Record<
    string,
    {
      /** Effective approaches with this persona */
      effectiveApproaches: string[];
      /** Ineffective approaches with this persona */
      ineffectiveApproaches: string[];
      /** Topics explained by this persona */
      explainedTopics: string[];
      /** Relationship cognitive growth stage */
      cognitiveGrowthStage: 'stranger' | 'acquaintance' | 'friend' | 'trusted_advisor';
    }
  >;

  /** Last updated */
  updatedAt: Date;
}
