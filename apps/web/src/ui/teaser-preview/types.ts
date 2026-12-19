/**
 * Shared types and SVG icons for the Teaser Preview System.
 *
 * @module teaser-preview/types
 */

export type TeaserType =
  | 'wellbeing'
  | 'patterns'
  | 'trust_insights'
  | 'life_context'
  | 'team_insights'
  | 'memories'
  | 'your_people'
  | 'growth_analytics'
  | 'habits';

export interface TeaserConfig {
  type: TeaserType;
  daysUntilData?: number; // Override automatic calculation
  customMessage?: string;
}

export interface TeaserContent {
  title: string;
  message: string;
  daysRequired: number;
  previewHtml: string;
}

export interface TeaserCssTokens {
  cBgElevated: string;
  cBorder08: string;
  cTint10: string;
  cTextPrimary: string;
  cTextSecondary: string;
  cBgSubtle03: string;
  cTextMuted: string;
  cBorder05: string;
  cBgSubtle02: string;
  cBorder10: string;
  cPersonaPrimary: string;
  cTint05: string;
  cMaya: string;
  cPeter: string;
  cNayan: string;
  cMixedBg: string;
  cMixedText: string;
  cCheckBg: string;
  cJordan: string;
  fs065: string;
  fs070: string;
  fs075: string;
  fs080: string;
  fs085: string;
  fs090: string;
  fs100: string;
  fs110: string;
  fs125: string;
  fs150: string;
  reducedTransition: string;
}

export const TEASER_ICONS = {
  sparkle:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
};
