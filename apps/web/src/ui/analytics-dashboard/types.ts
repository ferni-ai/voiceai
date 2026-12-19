/**
 * Analytics Dashboard Types, Constants & Helpers
 *
 * @module analytics-dashboard/types
 */

export interface StreakTrend {
  date: string;
  count: number;
  ritualId: string;
  personaId: string;
}

export interface MoodTrend {
  date: string;
  mood: 'sunny' | 'partly-cloudy' | 'cloudy' | 'rainy' | 'stormy';
  energy: 'high' | 'medium' | 'low';
}

export interface PredictionAccuracyTrend {
  date: string;
  accuracy: number;
  totalPredictions: number;
}

export interface GrowthInsight {
  id: string;
  type: string;
  area: string;
  before: string;
  after: string;
  evidence: string[];
  confidence: number;
  detectedAt: string;
  surfacedAt?: string;
  userReaction?: 'resonated' | 'neutral' | 'dismissed';
}

export interface GrowthSummary {
  totalInsights: number;
  surfacedInsights: number;
  resonatedInsights: number;
  topGrowthAreas: Array<{ area: string; count: number }>;
  recentInsights: GrowthInsight[];
  growthScore: number;
}

export interface AnalyticsDashboardData {
  // Overview stats
  totalDays: number;
  totalRituals: number;
  currentLongestStreak: number;
  averageMood: number; // 1-5 scale
  predictionAccuracy: number | null;

  // Trends (last 30 days)
  streakTrends: StreakTrend[];
  moodTrends: MoodTrend[];
  predictionTrends: PredictionAccuracyTrend[];

  // Insights
  bestDay: string | null; // Day of week
  mostConsistentRitual: string | null;
  improvementAreas: string[];

  // Growth insights (optional - loaded separately)
  growthSummary?: GrowthSummary;
  growthInsights?: GrowthInsight[];
}

export interface AnalyticsDashboardUICallbacks {
  onClose?: () => void;
  onExportData?: () => void;
}

export interface AnalyticsCssTokens {
  cBackdrop: string;
  cBorderSubtle: string;
  cShadow: string;
  cPersonaTint: string;
  cBorderStrong: string;
  d0: string;
  d1: string;
  fs1: string;
}

export const MOOD_VALUES: Record<string, number> = {
  sunny: 5,
  'partly-cloudy': 4,
  cloudy: 3,
  rainy: 2,
  stormy: 1,
};

export const MOOD_COLORS: Record<string, string> = {
  sunny: 'var(--color-semantic-success)',
  'partly-cloudy': 'var(--color-accent-primary)',
  cloudy: 'var(--color-semantic-warning)',
  rainy: 'var(--color-semantic-info)',
  stormy: 'var(--color-semantic-error)',
};

export function escapeHtml(text: string): string {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
