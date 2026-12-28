/**
 * Shared types for Memory Lane UI.
 *
 * @module ui/memory-lane/types
 */

export type TabId = 'highlights' | 'on-this-day' | 'timeline';

export interface Memory {
  id: string;
  content: string;
  title?: string;
  type: string;
  emotionalTone: string;
  occurredAt: string;
  personaId?: string;
  personaName?: string;
  topicTags: string[];
  yearAgo: number;
  score?: number;
  userReaction?: 'loved' | 'dismissed' | 'shared' | 'revisited';
}

export interface HighlightsResponse {
  memories: Memory[];
  hasMore: boolean;
  nextCursor?: string;
}

export interface OnThisDayResponse {
  memories: Memory[];
  today: { month: number; date: number; formatted: string };
  hasContent: boolean;
}

export interface TimelineGroup {
  label: string;
  memories: Memory[];
  count: number;
}

export interface TimelineResponse {
  groups: TimelineGroup[];
  totalMemories: number;
  hasMore: boolean;
}

export interface MemoryLaneCssTokens {
  backdropBg: string;
  vBgElevated: string;
  vShadow2xl: string;
  vAccent: string;
  vTextPrimary: string;
  vTextSecondary: string;
  vBgSubtle05: string;
  vBorderSubtle08: string;
  vTextMuted: string;
  vBgSubtle02: string;
  vBorderSubtle10: string;
  vBgHover: string;
  vAccentSubtle: string;
  vError: string;
  vJoyful: string;
  vMeaningful: string;
  vProud: string;
  vTender: string;
  vFunny: string;
  vHopeful: string;
  vGrowth: string;
  vGrateful: string;
  vMilestone: string;
  vBittersweet: string;
  vShadowXl: string;
  vAccentSoft: string;
  imp: string;
}
