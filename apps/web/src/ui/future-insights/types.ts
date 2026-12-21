/**
 * Shared types for Future Insights UI.
 *
 * @module ui/future-insights/types
 */

export interface TimeHorizon {
  id: string;
  days: number;
  labelKey: string;
  taglineKey: string;
  insights: InsightTeaser[];
  unlocked: boolean;
}

export interface InsightTeaser {
  capabilityKey: string;
  icon: string;
  previewKey: string;
  exampleKey: string;
}

export interface FutureInsightsCssTokens {
  backdropBg: string;
  elevatedBg: string;
  textPrimary: string;
  bgSubtle05: string;
  bgSubtle02: string;
  bgHover: string;
  textSecondary: string;
  textMuted: string;
  personaTint10: string;
  personaTint05: string;
  personaPrimary: string;
  personaPrimary20: string;
  personaPrimary30: string;
  border10: string;
  border05: string;
  border15: string;
  activeNodeShadow: string;
  durFast: string;
  durNormal: string;
  durSlow: string;
  fs060: string;
  fs065: string;
  fs070: string;
  fs080: string;
  fs085: string;
  fs090: string;
  fs125: string;
  fs150: string;
  fs175: string;
}
