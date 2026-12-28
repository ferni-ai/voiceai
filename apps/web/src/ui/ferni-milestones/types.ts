/**
 * Ferni Milestones Types & Default State
 *
 * @module ferni-milestones/types
 */

/** Valid milestone IDs for triggering celebrations */
export type MilestoneType =
  | 'first-hello'
  | 'week-together'
  | 'month-of-growth'
  | 'one-year'
  | 'welcome-back'
  | 'streak-7'
  | 'streak-30'
  | 'full-circle'
  | 'found-your-person'
  | 'team-player'
  | 'hundred-conversations'
  | 'explorer'
  | 'secret-keeper'
  | 'theme-seeker'
  | 'gratitude'
  | 'celebration'
  | 'brave'
  | 'consistent'
  // Persona bonds
  | 'ferni-bond'
  | 'peter-scholar'
  | 'alex-wordsmith'
  | 'maya-builder'
  | 'jordan-planner'
  | 'nayan-sage'
  // Time & seasons
  | 'three-month'
  | 'six-month'
  | 'fifty-talks';

export interface Milestone {
  id: MilestoneType;
  category: 'relationship' | 'team' | 'conversation' | 'discovery' | 'sweet';
  name: string;
  // Ferni's warm message when this milestone happens
  message: string;
  // Optional subtitle for context
  subtitle?: string;
  // Has this milestone been celebrated?
  celebrated: boolean;
  celebratedAt?: number;
  outreachDone?: boolean; // the server answered sent or already-sent; until then it retries
  // Progress tracking (for multi-step milestones)
  progress?: number;
  target?: number;
  /** Emoji/icon for the milestone type */
  emoji?: string;
  /** Persona who celebrated with the user */
  personaId?: string;
}

export interface MilestoneProgress {
  // Relationship tracking
  firstConversation?: boolean;
  conversationDays: string[]; // ISO date strings
  longestStreak: number;
  currentStreak: number;
  lastConversationDate?: string;

  // Team tracking
  personasUsed: Set<string>;
  personaConversations: Record<string, number>;
  naturalHandoffs: number;

  // Conversation tracking
  totalConversations: number;

  // Discovery tracking
  easterEggsFound: Set<string>;
  themesUsed: Set<string>;

  // Sweet moments
  thankYouCount: number;
  celebrationsShared: number;
  vulnerableMoments: number;
}

export interface MilestoneCssTokens {
  accentRelationship: string;
  accentTeam: string;
  accentConversation: string;
  accentDiscovery: string;
  accentSweet: string;
  glowFallback: string;
  glowDuration: string;
  contentBg: string;
  contentShadow: string;
  msgColor: string;
  subColor: string;
  darkContentBg: string;
  darkMsgColor: string;
  darkSubColor: string;
}

export function createDefaultProgress(): MilestoneProgress {
  return {
    conversationDays: [],
    longestStreak: 0,
    currentStreak: 0,
    personasUsed: new Set(),
    personaConversations: {},
    naturalHandoffs: 0,
    totalConversations: 0,
    easterEggsFound: new Set(),
    themesUsed: new Set(),
    thankYouCount: 0,
    celebrationsShared: 0,
    vulnerableMoments: 0,
  };
}
