/**
 * User Profile Financial, Life, Preference & Music Memory Types
 *
 * @module types/profile/financial-and-life
 */

/**
 * User's risk tolerance profile
 */
export interface RiskProfile {
  tolerance: 'conservative' | 'moderate' | 'aggressive' | 'unknown';
  confidence: number; // 0-1, how confident we are in this assessment
  assessedAt: Date;
  factors: string[]; // e.g., ["near retirement", "stable income", "low debt"]
}

/**
 * Financial goal with progress tracking
 */
export interface FinancialGoal {
  id: string;
  name: string;
  type: 'retirement' | 'education' | 'home' | 'emergency' | 'travel' | 'other';

  // Target
  targetAmount?: number;
  targetDate?: Date;
  timeHorizon: 'short' | 'medium' | 'long' | 'unknown'; // <5y, 5-15y, >15y

  // Progress
  currentProgress?: number;
  progressPercent?: number;

  // Status
  status: 'planning' | 'active' | 'on_track' | 'behind' | 'achieved' | 'abandoned';
  priority: 'high' | 'medium' | 'low';

  // History
  createdAt: Date;
  updatedAt: Date;
  milestones?: Array<{ date: Date; note: string }>;

  // Jack's perspective
  jackNotes?: string; // Jack's personal observations about this goal
}

/**
 * Significant investment-related event
 */
export interface InvestmentEvent {
  id: string;
  timestamp: Date;
  type:
    | 'started_investing'
    | 'major_contribution'
    | 'withdrawal'
    | 'rebalance'
    | 'market_concern'
    | 'goal_reached'
    | 'strategy_change'
    | 'question_asked';
  description: string;
  emotionalContext?: string;
  outcome?: string;
}

/**
 * Primary financial concern
 */
export type PrimaryConcern =
  | 'retirement'
  | 'savings'
  | 'debt'
  | 'education'
  | 'market_volatility'
  | 'inflation'
  | 'job_security'
  | 'healthcare'
  | 'legacy'
  | 'general'
  | 'none';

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
 * Investment account types
 */
interface InvestmentAccount {
  type: '401k' | 'IRA' | 'Roth IRA' | 'Brokerage' | 'HSA' | 'Other';
  hasAccount: boolean;
}

/**
 * User's current financial situation
 */
export interface FinancialSituation {
  hasEmergencyFund: boolean;
  hasDebt: boolean;
  debtTypes?: string[];
  investmentAccounts: InvestmentAccount[];
  monthlyIncome?: number;
  monthlyExpenses?: number;
}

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
 * 🎧 Music preferences learned across sessions
 */
export interface MusicMemory {
  /** Artists they've requested or enjoyed */
  favoriteArtists: string[];
  /** Genres they gravitate toward */
  favoriteGenres: string[];
  /** Artists/genres they've skipped or disliked */
  dislikedArtists: string[];
  /** Total tracks played across all sessions */
  totalTracksPlayed: number;
  /** Last artist played */
  lastPlayedArtist?: string;
  /** Last track played */
  lastPlayedTrack?: string;
  /** Time of day they usually listen */
  preferredMusicTimes?: Array<'morning' | 'afternoon' | 'evening' | 'night'>;
  /** Moods when they tend to want music */
  musicMoods?: string[];
  /** Music preferences by mood (mood -> list of artists/genres) */
  moodMusicPreferences?: Record<string, string[]>;
  /** Special music moments shared with the user */
  sharedMoments?: Array<{ description: string; artist: string; timestamp: number }>;
  /** Last updated */
  updatedAt?: Date;
}
