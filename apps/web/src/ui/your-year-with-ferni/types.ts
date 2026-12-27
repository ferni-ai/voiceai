/**
 * Types for the "Your Year with Ferni" Visualization UI
 *
 * @module ui/your-year-with-ferni/types
 */

export interface YearData {
  userId: string;
  startDate: Date;
  conversationCounts: DayData[];
  emotionalJourney: EmotionalMoment[];
  teamUnlocks: TeamUnlock[];
  dreams: DreamProgress[];
  commitments: CommitmentSummary[];
  milestones: Milestone[];
  topTopics: TopicSummary[];
  relationshipGrowth: RelationshipGrowth;
  stats: YearStats;
}

export interface DayData {
  date: string; // YYYY-MM-DD
  count: number;
  dominantEmotion?: string;
}

export interface EmotionalMoment {
  date: Date;
  emotion: string;
  context?: string;
  intensity: number;
}

export interface TeamUnlock {
  personaId: string;
  personaName: string;
  primaryColor: string;
}

export interface DreamProgress {
  dream: string;
  type: string;
  mentionedAt: Date;
  status: 'active' | 'dormant' | 'achieved';
  mentionCount: number;
}

export interface CommitmentSummary {
  type: 'intention' | 'promise' | 'decision';
  count: number;
  followedUp: number;
}

export interface Milestone {
  date: Date;
  type: string;
  description: string;
}

export interface TopicSummary {
  topic: string;
  count: number;
  lastDiscussed: Date;
}

export interface RelationshipGrowth {
  peopleTracked: number;
  newConnections: number;
  deepenedRelationships: number;
}

export interface YearStats {
  totalConversations: number;
  totalMinutes?: number;
  averageConversationsPerWeek: number;
  mostActiveMonth: string;
  dreamsTracked: number;
  commitmentsKept: number;
}

export interface PersonaGradient {
  light: string;
  dark: string;
  ring: string;
}

export interface YourYearCssTokens {
  backdropBg: string;
  bgElevated: string;
  bgTertiary: string;
  bgSecondary: string;
  bgPrimary: string;
  borderSubtle: string;
  borderDefault: string;
  textPrimary: string;
  textSecondary: string;
  textTertiary: string;
  textMuted: string;
  focusRing: string;
  shadowSm: string;
  durFast: string;
  easeOutFallback: string;
  fs11: string;
  ferniColor: string;
  ferniSubtle15: string;
  heatmapLevel2: string;
  heatmapLevel3: string;
  timelineDotShadow: string;
  dreamAchievedBg: string;
  dreamAchievedBorder: string;
  avatarGradStart: string;
  avatarGradEnd: string;
  avatarRingStroke: string;
}
