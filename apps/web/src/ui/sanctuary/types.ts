/**
 * Sanctuary UI Types
 *
 * @module ui/sanctuary/types
 */

export interface TimeContext {
  period: 'morning' | 'afternoon' | 'evening' | 'night';
  dayOfWeek: string;
  isWeekend: boolean;
}

export interface EmotionalState {
  primary: string;
  energy: 'high' | 'medium' | 'low';
  trend?: 'rising' | 'stable' | 'falling';
  lastCheckin?: string;
}

export interface BetterThanHumanInsight {
  id: string;
  type: 'pattern' | 'memory' | 'observation' | 'prediction';
  icon: string;
  title: string;
  description: string;
  personaId?: string;
  actionable?: boolean;
  action?: string;
}

export type PracticeCategory = 'ground' | 'reflect' | 'explore' | 'connect' | 'grow';

export interface GuidedPractice {
  id: string;
  name: string;
  description: string;
  category: PracticeCategory;
  duration?: string;
  personaId: string;
  prompt: string;
  icon?: string;
  recommended?: boolean;
  recommendedReason?: string;
}

export interface Inspiration {
  id: string;
  type: 'quote' | 'wisdom' | 'nudge' | 'celebration';
  content: string;
  source?: string;
  personaId?: string;
}

export interface UserStats {
  conversationCount: number;
  currentStreak: number;
  teamMembersUnlocked: number;
  topTopics: string[];
}

export interface SanctuaryData {
  greeting: string;
  timeContext: TimeContext;
  emotionalState?: EmotionalState;
  insights: BetterThanHumanInsight[];
  practices: GuidedPractice[];
  inspirations: Inspiration[];
  userStats?: UserStats;
}

export interface SanctuaryCssTokens {
  cBackdrop: string;
  cBgElevated: string;
  cWarm02: string;
  cWarm04: string;
  cWarm04Hover: string;
  cWarm05: string;
  cWarm08: string;
  cWarm10: string;
  cTextPrimary: string;
  cTextSecondary: string;
  cTextMuted: string;
  cAccent: string;
  cAccent04: string;
  cAccent08: string;
  cAccent15: string;
  cAccentHover: string;
  cFerni: string;
  cFerni04: string;
  cDarkElevated: string;
  cDarkSurface03: string;
  cDarkSurface04: string;
  cDarkBorder08: string;
  cDarkGold08: string;
  cDarkGold20: string;
  shContent: string;
  shRecHover: string;
  d02: string;
  d03: string;
  d05: string;
  fs10: string;
  fs11: string;
  fs12: string;
  fs13: string;
  fs14: string;
  fs16: string;
}
