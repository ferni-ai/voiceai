/**
 * Insights View Types
 *
 * Shared data contracts and verbatim CSS token table for the Insights View modal.
 *
 * @module insights-view/types
 */

export interface InsightData {
  /** Current emotional state */
  presence?: {
    weather: 'sunny' | 'partly-cloudy' | 'cloudy' | 'rainy' | 'stormy' | 'foggy' | 'rainbow';
    energy: 'high' | 'medium' | 'low';
    note?: string;
  };

  /** Ferni's observations - the superhuman part */
  noticing?: Array<{
    type: 'pattern' | 'growth' | 'concern' | 'celebration' | 'memory';
    insight: string;
    evidence?: string;
    personaId?: string;
  }>;

  /** Current life chapter */
  chapter?: {
    title: string;
    type:
      | 'struggle'
      | 'growth'
      | 'triumph'
      | 'transition'
      | 'loss'
      | 'discovery'
      | 'connection'
      | 'decision';
    duration?: string;
    arcSummary?: string;
  };

  /** Things Ferni is holding for them */
  holding?: {
    commitments?: Array<{ text: string; daysAgo: number }>;
    dreams?: Array<{ dream: string; status: 'active' | 'dormant' }>;
    upcomingDates?: Array<{ name: string; daysUntil: number }>;
  };

  /** Gentle growth markers (not streak numbers) */
  growth?: {
    message: string;
    details?: string;
  };

  /** Relationship with Ferni */
  relationship?: {
    daysTogether: number;
    conversations: number;
    milestone?: string;
  };
}

export interface ChapterCopy {
  icon: string;
  verbKey: string;
  encouragementKey: string;
}

export interface InsightsCssTokens {
  backdrop: string;
  cardBg: string;
  glowTint: string;
  ringTint: string;
  bgSecondaryWarm: string;
  personaPrimary: string;
  personaSecondary: string;
  iconInnerShadow: string;
  capMemoryA: string;
  capMemoryB: string;
  capPatternA: string;
  capPatternB: string;
  personaPeter: string;
  capGrowthA: string;
  capGrowthB: string;
  personaMaya: string;
  capConcernA: string;
  capConcernB: string;
  personaJordan: string;
  midnightGlow: string;
  midnightRingB: string;
  midnightBgTertiary: string;
  midnightMemoryA: string;
  midnightMemoryB: string;
  midnightPatternA: string;
  midnightPatternB: string;
  midnightGrowthA: string;
  midnightGrowthB: string;
  midnightConcernA: string;
  midnightConcernB: string;
  glowDuration: string;
  floatDuration: string;
  zeroDelay: string;
  imp: string;
}
