/**
 * User Profile Types
 *
 * Comprehensive type definitions for persistent user memory,
 * preferences, relationship history, and financial context.
 * Domain sub-types live in `src/types/profile/*.ts` and are re-exported here.
 */

import type { HumanMemory } from './human-memory.js';
import type { PersonalJourneyData } from './personal-journey.js';
import type { SubscriptionData } from './subscription.js';
import type {
  CommunicationStyle,
  ConversationSummary,
  EmotionalPattern,
  FamilyMember,
  KeyMoment,
  PerPersonaRelationshipData,
  PersonaRelationshipStage,
  SharedStory,
  SpeakingPace,
  VoiceSketch,
} from './profile/shared-core-types.js';
import type {
  FinancialGoal,
  FinancialSituation,
  InvestmentEvent,
  PrimaryConcern,
  RiskProfile,
} from './profile/shared-financial-types.js';
import type {
  AffinityScore,
  GameMemory,
  GameMilestone,
  GameSessionRecord,
  GuessTimingRecord,
  MusicMemory,
  MusicalPersonalityTrait,
} from './profile/shared-entertainment-types.js';
import type {
  LifeEvent,
  LifeStage,
  UserHumanizingState,
  UserPreferences,
  UserProfileStage,
} from './profile/profile-core-fields.js';
import type {
  UserConversationPatterns,
  UserEmotionalTrend,
  UserFinancialJourney,
  UserOpenCommitment,
  UserOpenThread,
  UserPersonaMemories,
  UserProactiveInsight,
  UserPromisedFollowUp,
  UserRecentTopic,
  UserResponseQuality,
  UserVoicePace,
} from './profile/intelligence-sections.js';
import type {
  UserBackgroundData,
  UserCognitiveIntelligence,
  UserContactInfo,
  UserExtractedDetail,
  UserLocationInfo,
  UserOnboardingState,
  UserProductivityData,
} from './profile/cognitive-and-data.js';

// Re-export all public types for backward compatibility
export type {
  VoiceSketch,
  EmotionalPattern,
  KeyMoment,
  ConversationSummary,
  FinancialGoal,
  InvestmentEvent,
  LifeStage,
  MusicMemory,
  GameSessionRecord,
  AffinityScore,
  GameMilestone,
  MusicalPersonalityTrait,
  GuessTimingRecord,
  GameMemory,
  UserProfileStage as RelationshipStage,
  FamilyMember,
  PersonaRelationshipStage,
  PerPersonaRelationshipData,
};

/**
 * Complete user profile with all persistent data
 */
export interface UserProfile {
  // Identity
  id: string;
  name?: string;
  preferredName?: string; // What Jack calls them
  linkedIdentifiers?: string[]; // Phone numbers, auth IDs linked to this profile

  // Voice Recognition - "Your voice sounds familiar"
  voiceSketch?: VoiceSketch; // Compact voice characteristics for cross-device recognition

  // Onboarding State (synced across devices)
  onboarding?: UserOnboardingState;

  // Contact Information (for Alex's communication features)
  contactInfo?: UserContactInfo;

  // Integration Status (for tool loading optimization)
  hasCalendarLinked?: boolean; // User has connected Google/Apple Calendar
  hasSpotifyLinked?: boolean; // User has connected Spotify

  // 📍 Location (Better than Human - we remember where you are)
  location?: UserLocationInfo;

  // Timestamps
  firstContact: Date;
  lastContact: Date;
  totalConversations: number;
  totalMinutesTalked: number;

  // Communication preferences (learned)
  communicationStyle: CommunicationStyle;
  speakingPace: SpeakingPace;
  averageWPM?: number;
  preferredTopics: string[];
  avoidTopics: string[]; // Topics they've shown discomfort with
  humorAppreciation: 'high' | 'medium' | 'low'; // Do they enjoy Jack's jokes?

  // Relationship
  relationshipStage: UserProfileStage;
  familyMembers: FamilyMember[];
  keyMoments: KeyMoment[];
  sharedStories: SharedStory[]; // Stories Jack has told them
  emotionalPatterns: EmotionalPattern[];

  // Financial context
  riskProfile: RiskProfile;
  goals: FinancialGoal[];
  primaryConcerns: PrimaryConcern[];
  investmentEvents: InvestmentEvent[];
  hasInvestments: boolean;
  investmentExperience: 'beginner' | 'intermediate' | 'experienced' | 'unknown';
  financialSituation?: FinancialSituation;
  financialAnxietyTriggers?: string[];

  // Life context
  lifeStage?: LifeStage;
  lifeEvents?: LifeEvent[]; // Significant life events (wedding, baby, first home, etc.)

  // Preferences
  preferences: UserPreferences;

  // 🎧 Music preferences (cross-session)
  musicMemory?: MusicMemory;

  /** 🎮 Game history and stats across sessions */
  gameMemory?: GameMemory;
  conversationSummaries: ConversationSummary[];
  conversationDays?: string[]; // Days with a saved summary; read on load, never stored (conversation-days.ts)
  lastConversationSummary?: string; // Quick access to most recent
  lastCallerSummary?: string; // the same, only from a summary checked for who said what
  openQuestions: string[]; // Things they asked that weren't fully addressed
  pendingFollowUps: Array<{ topic: string; targetDate: Date; reason: string }>;

  // Session state (for current conversation)
  currentSessionId?: string;
  currentMood?: string;
  currentEnergyLevel?: 'low' | 'medium' | 'high';

  // Custom data (for extensibility)
  customData?: Record<string, unknown>;

  // Extracted details & cross-session humanizing state
  extractedDetails?: UserExtractedDetail[];
  humanizingState?: UserHumanizingState;

  // Advanced intelligence & proactive insight data
  responseQuality?: UserResponseQuality;
  conversationPatterns?: UserConversationPatterns;
  proactiveInsights?: UserProactiveInsight[];
  recentTopics?: UserRecentTopic[];
  emotionalTrend?: UserEmotionalTrend;
  openCommitments?: UserOpenCommitment[];
  financialJourney?: UserFinancialJourney;
  openThreads?: UserOpenThread[];
  promisedFollowUps?: UserPromisedFollowUp[];
  voicePace?: UserVoicePace;

  // Persona memories, productivity, background & cognitive intelligence
  personaMemories?: UserPersonaMemories;
  productivityData?: UserProductivityData;
  backgroundData?: UserBackgroundData;
  cognitiveIntelligence?: UserCognitiveIntelligence;

  /** Subscription tier and usage tracking */
  subscription?: SubscriptionData;

  /** Human-centric memory capturing the texture of the relationship */
  humanMemory?: Partial<HumanMemory>;

  /** Personal journey awareness data */
  personalJourney?: Partial<PersonalJourneyData>;

  // Metadata
  createdAt: Date;
  updatedAt: Date;
  version: number; // For migration purposes
}

/**
 * Create a new user profile with defaults
 */
export function createUserProfile(id: string, name?: string): UserProfile {
  const now = new Date();

  return {
    id,
    name,
    contactInfo: undefined, // Will be populated when user provides phone/email
    firstContact: now,
    lastContact: now,
    totalConversations: 0,
    totalMinutesTalked: 0,

    communicationStyle: 'mixed',
    speakingPace: 'moderate',
    preferredTopics: [],
    avoidTopics: [],
    humorAppreciation: 'medium',

    relationshipStage: 'new_acquaintance',
    familyMembers: [],
    keyMoments: [],
    sharedStories: [],
    emotionalPatterns: [],

    riskProfile: {
      tolerance: 'unknown',
      confidence: 0,
      assessedAt: now,
      factors: [],
    },
    goals: [],
    primaryConcerns: [],
    investmentEvents: [],
    hasInvestments: false,
    investmentExperience: 'unknown',
    financialSituation: undefined,
    financialAnxietyTriggers: [],

    lifeStage: undefined,

    preferences: {
      verbosity: 'balanced',
      topicsToAvoid: [],
      wantsProactiveAdvice: true,
      financialPrivacyLevel: 'moderate',
      // Voice preferences - defaults to American, can be auto-detected or user-set
      preferredAccent: 'american',
      accentAutoDetected: true,
    },

    conversationSummaries: [],
    openQuestions: [],
    pendingFollowUps: [],

    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}

/**
 * Update relationship stage based on interaction count and depth
 */
export function calculateRelationshipStage(profile: UserProfile): UserProfileStage {
  const { totalConversations, totalMinutesTalked, keyMoments } = profile;
  const deepMoments = keyMoments.filter((m) => m.emotionalWeight === 'heavy').length;

  if (totalConversations <= 2) {
    return 'new_acquaintance';
  }

  if (totalConversations <= 5 && totalMinutesTalked < 60) {
    return 'getting_to_know';
  }

  if (totalConversations >= 10 && deepMoments >= 3) {
    return 'old_friend';
  }

  if (totalConversations >= 5 || deepMoments >= 1) {
    return 'trusted_advisor';
  }

  return 'getting_to_know';
}

/**
 * Merge new session data into existing profile
 */
export function updateProfileFromSession(
  profile: UserProfile,
  sessionData: Partial<{
    name: string;
    mood: string;
    energyLevel: 'low' | 'medium' | 'high';
    topicsDiscussed: string[];
    emotionalMoments: EmotionalPattern[];
    questionsAsked: string[];
    sessionDurationMinutes: number;
  }>
): UserProfile {
  const updated = { ...profile };
  const now = new Date();

  // Update name - always update if provided (allows name corrections)
  if (sessionData.name) {
    updated.name = sessionData.name;
  }

  updated.lastContact = now;
  updated.totalConversations += 1;
  updated.totalMinutesTalked += sessionData.sessionDurationMinutes || 0;

  // Update current session state
  updated.currentMood = sessionData.mood;
  updated.currentEnergyLevel = sessionData.energyLevel;

  // Learn topics
  if (sessionData.topicsDiscussed) {
    for (const topic of sessionData.topicsDiscussed) {
      if (!updated.preferredTopics.includes(topic)) {
        updated.preferredTopics.push(topic);
      }
    }
  }

  // Track emotional patterns
  if (sessionData.emotionalMoments) {
    updated.emotionalPatterns.push(...sessionData.emotionalMoments);
    // Keep only last 50 patterns
    if (updated.emotionalPatterns.length > 50) {
      updated.emotionalPatterns = updated.emotionalPatterns.slice(-50);
    }
  }

  // Track open questions
  if (sessionData.questionsAsked) {
    updated.openQuestions.push(...sessionData.questionsAsked);
    // Dedupe and limit
    updated.openQuestions = [...new Set(updated.openQuestions)].slice(-20);
  }

  // Update relationship stage
  updated.relationshipStage = calculateRelationshipStage(updated);

  updated.updatedAt = now;
  updated.version += 1;

  return updated;
}

export default UserProfile;
