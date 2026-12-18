/**
 * User Profile Relationship & Humanizing State Types
 *
 * Global and per-persona relationship stages, family members,
 * and cross-session persona humanizing state.
 *
 * @module types/profile/relationship-types
 */

/**
 * Relationship stage with Jack
 */
export type UserProfileStage =
  | 'new_acquaintance' // First few conversations
  | 'getting_to_know' // Learning about each other
  | 'trusted_advisor' // Regular, trusted relationship
  | 'old_friend'; // Deep, long-term relationship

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
