/**
 * User Profile Core Fields (Unique to UserProfile)
 *
 * Domain sub-types not declared in the bounded-context profile aggregates:
 * life stage, life events, user preferences, global profile stage,
 * and cross-session persona humanizing state.
 *
 * @module types/profile/profile-core-fields
 */

import type { PerPersonaRelationshipData, PersonaRelationshipStage } from './shared-core-types.js';

/**
 * Life stage of the user
 */
export type LifeStage =
  'young_adult' | 'early_career' | 'mid_career' | 'pre_retirement' | 'retirement';

/**
 * Significant life event (for Jordan's Life's Firsts coordination)
 */
export interface LifeEvent {
  id: string;
  type:
    | 'wedding'
    | 'baby'
    | 'first_home'
    | 'graduation'
    | 'retirement_start'
    | 'milestone_birthday'
    | 'career_change'
    | 'relocation'
    | 'loss'
    | 'celebration'
    | 'other';
  title: string;
  description?: string;
  date?: Date; // When it happened or will happen
  status: 'planning' | 'upcoming' | 'in_progress' | 'completed' | 'ongoing';

  // Planning context (for Jordan)
  budget?: number;
  checklist?: Array<{
    id: string;
    task: string;
    completed: boolean;
    dueDate?: Date;
    assignee?: 'jordan' | 'maya' | 'alex' | 'user';
  }>;

  // Related team members involved
  teamInvolved?: Array<'jordan' | 'maya' | 'alex' | 'jack' | 'peter'>;

  // Memory and sentiment
  emotionalSignificance: 'routine' | 'meaningful' | 'major' | 'life_changing';
  userSentiment?: 'excited' | 'anxious' | 'neutral' | 'mixed' | 'stressed';

  // Timestamps
  createdAt: Date;
  updatedAt: Date;
  completedAt?: Date;

  // Notes from team members
  notes?: Array<{
    from: string;
    content: string;
    timestamp: Date;
  }>;
}

/**
 * Verbosity preference
 */
type VerbosityPreference = 'concise' | 'balanced' | 'storytelling';

/**
 * User preferences for personalization
 */
export interface UserPreferences {
  verbosity: VerbosityPreference;
  topicsToAvoid: string[];
  preferredGreeting?: string;
  wantsProactiveAdvice: boolean;
  financialPrivacyLevel: 'open' | 'moderate' | 'private';

  // 🌍 International Voice Preferences
  /** Preferred English accent for TTS (american, british, australian, indian) */
  preferredAccent?: 'american' | 'british' | 'australian' | 'indian';
  /** Primary language code (e.g., 'en-US', 'en-GB') - auto-detected or manually set */
  locale?: string;
  /** All detected/preferred languages (from browser Accept-Language) */
  locales?: string[];
  /** Whether the accent was auto-detected or manually set by user */
  accentAutoDetected?: boolean;

  // 🔔 Reminder Settings
  /** Settings for important date reminders (birthdays, anniversaries, etc.) */
  reminderSettings?: {
    enabled: boolean;
    daysBefore: number;
    channels: {
      voice: boolean;
      push: boolean;
      email: boolean;
    };
    includeGiftSuggestions: boolean;
    includeMessageDrafts: boolean;
  };
  /** Cached upcoming important dates to remind about */
  upcomingReminders?: Array<{
    type: string;
    date: string;
    contactName?: string;
  }>;
}

/**
 * Relationship stage with Jack
 */
export type UserProfileStage =
  | 'new_acquaintance' // First few conversations
  | 'getting_to_know' // Learning about each other
  | 'trusted_advisor' // Regular, trusted relationship
  | 'old_friend'; // Deep, long-term relationship

/**
 * Humanizing state persisted across sessions.
 * Enables the AI to remember mood patterns, spontaneous shares,
 * and build genuine relationship depth over time.
 */
export interface UserHumanizingState {
  /** Tags from spontaneous shares already used (to avoid repetition) */
  usedShareTags: string[];

  /** Total spontaneous shares across all sessions */
  totalSpontaneousShares: number;

  /** Last persona mood (for continuity) */
  lastMood?:
    | 'energized'
    | 'reflective'
    | 'playful'
    | 'grounded'
    | 'tired_but_present'
    | 'philosophical'
    | 'nostalgic';

  /** Mood history (last 10 moods for pattern detection) */
  moodHistory?: Array<{
    mood: string;
    timestamp: Date;
    sessionId: string;
  }>;

  /** Stories/micro-stories told to this user */
  storiesTold?: string[];

  /** Hot takes shared with this user */
  hotTakesShared?: string[];

  /** Inner world content revealed */
  innerWorldRevealed?: Array<{
    type: string;
    content: string;
    sharedAt: Date;
  }>;

  /** Relationship transition moments */
  relationshipMilestones?: Array<{
    from: string;
    to: string;
    timestamp: Date;
    acknowledgmentGiven: boolean;
  }>;

  /** Vulnerability moments shared by persona */
  vulnerabilityMoments?: number;

  /** Greetings used (hashes to prevent repetition) */
  usedGreetings?: string[];

  /** Last greeting timestamp */
  lastGreetingAt?: Date;

  /** Last updated */
  updatedAt: Date;

  /** Per-persona meeting counts (for self-aware entrances) */
  perPersonaMeetingCounts?: Record<string, number>;

  /** Last topic discussed with each persona (for memory callbacks) */
  perPersonaLastTopic?: Record<string, string>;

  /** Per-persona relationship stage (stranger -> acquaintance -> friend -> trusted_advisor) */
  perPersonaRelationshipStage?: Record<string, PersonaRelationshipStage>;

  /** Per-persona relationship depth data */
  perPersonaRelationshipData?: Record<string, PerPersonaRelationshipData>;
}
