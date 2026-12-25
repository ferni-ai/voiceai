/**
 * Journey Trust Insights Loader
 *
 * Loads Trust Insights from cache or backend and transforms the response into
 * the view model used by the Journey modal.
 *
 * @module journey/trust-loader
 */

import { createLogger } from '../../utils/logger.js';
import { fetchJourneyData, loadFromCache } from '../trust-journey/data.js';
import { transformTrustData } from './trust-insights.js';
import type { TrustInsights } from './types.js';

const log = createLogger('JourneyUI');

export type TrustInsightsLoadResult =
  | { status: 'data'; data: TrustInsights }
  | { status: 'empty' }
  | { status: 'error' };

export async function fetchTrustInsights(): Promise<TrustInsightsLoadResult> {
  try {
    const cached = loadFromCache();
    if (cached) {
      return { status: 'data', data: transformTrustData(cached) };
    }

    const fetchState = {
      isInitialized: true,
      journeyPanel: null,
      styleElement: null,
      cachedData: null,
      isLoading: false,
      error: null,
      timelineOffset: 0,
      timelineFilter: 'all' as const,
      focusCleanup: null,
    };

    const { data, error } = await fetchJourneyData(fetchState, false);
    if (error && !data) return { status: 'error' };
    if (data) return { status: 'data', data: transformTrustData(data) };
    return { status: 'empty' };
  } catch (err) {
    log.warn('Failed to load trust insights:', err);
    return { status: 'error' };
  }
}
