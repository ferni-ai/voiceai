/**
 * Journey UI Types
 *
 * Shared types for the Your Journey modal, connection banner, trust insights,
 * and milestone scrapbook.
 *
 * @module journey/types
 */

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'speaking' | 'error';

export interface TrustInsights {
  growthMoments: number;
  winsCelebrated: number;
  boundariesSet: number;
  sharedMoments: number;
  growthPatterns: Array<{ type: string; count: number }>;
  recentWins: Array<{ type: string; description: string }>;
  timeline: Array<{ date: string; type: string; title: string; description: string }>;
}

export interface JourneyCategoryMeta {
  icon: string;
  titleKey: string;
  color: string;
}
