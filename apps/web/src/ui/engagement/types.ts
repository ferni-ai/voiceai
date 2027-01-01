/**
 * Shared types for Engagement UI modules.
 *
 * @module ui/engagement/types
 */

export interface RitualStreakData {
  ritualId: string;
  ritualName: string;
  personaId: string;
  currentStreak: number;
  longestStreak: number;
  lastCompletedAt: string | null;
  dueToday: boolean;
}

export interface EmotionalWeatherData {
  primary: 'sunny' | 'partly-cloudy' | 'cloudy' | 'rainy' | 'stormy' | 'foggy' | 'rainbow';
  energy: 'high' | 'medium' | 'low';
  note?: string;
  recordedAt: string;
}

export interface EngagementStats {
  totalRitualDays: number;
  longestOverallStreak: number;
  currentActiveStreaks: number;
  predictionAccuracy?: number;
  teamHuddlesAttended: number;
}

export interface EngagementData {
  ritualStreaks: RitualStreakData[];
  weatherHistory: EmotionalWeatherData[];
  stats: EngagementStats;
  lastEngagementAt: string | null;
}

export interface EngagementCssTokens {
  backdrop: string;
  cardBg: string;
  trendPointDelay: string;
  imp: string;
}
