/**
 * Roadmap Panel Shared Types & Formatting Helpers
 */

import type { RoadmapFeature } from '../../services/roadmap.service.js';

export type RoadmapCategory = RoadmapFeature['category'];

/** Category value matching roadmapService's core capabilities group. */
export const CATEGORY_PLATFORM: RoadmapCategory = 'platform';

export interface RoadmapEventHandlers {
  onHide: () => void;
  onShowOverview: () => void;
  onShowFeatureDetail: (feature: RoadmapFeature) => void;
  onShowSuggestion: () => void;
  onShowSuggestionSuccess: () => void;
}

/**
 * Format number with K suffix for thousands.
 */
export function formatRoadmapNumber(num: number): string {
  if (num >= 1000) {
    return (num / 1000).toFixed(1).replace(/\.0$/, '') + 'K';
  }
  return num.toLocaleString();
}
