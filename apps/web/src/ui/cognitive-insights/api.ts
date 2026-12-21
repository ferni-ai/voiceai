/**
 * Cognitive Insights Superhuman API
 *
 * Fetches proactive superhuman memory insights and merges them into
 * CognitiveInsightsData payloads.
 *
 * @module cognitive-insights/api
 */

import { apiGet } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import type { CognitiveInsightsData, SuperhumanInsight, TopicAbsence } from './types.js';

const log = createLogger('CognitiveInsights');

/**
 * Fetch superhuman insights from the API.
 * Returns insights for the current user's proactive memory features.
 */
export async function fetchSuperhumanInsights(): Promise<{
  insights: SuperhumanInsight[];
  temporalContext: { isSpecialDate: boolean; specialDateInfo?: string; seasonalPattern?: string };
  topicAbsences: TopicAbsence[];
} | null> {
  try {
    const response = await apiGet<{
      insights?: SuperhumanInsight[];
      temporalContext?: {
        isSpecialDate: boolean;
        specialDateInfo?: string;
        seasonalPattern?: string;
      };
      topicAbsences?: TopicAbsence[];
    }>('/api/cognitive/superhuman-insights');

    if (!response.ok || !response.data) {
      log.warn('Failed to fetch superhuman insights:', response.status);
      return null;
    }

    return {
      insights: response.data.insights ?? [],
      temporalContext: response.data.temporalContext ?? { isSpecialDate: false },
      topicAbsences: response.data.topicAbsences ?? [],
    };
  } catch (error) {
    log.warn('Error fetching superhuman insights:', error);
    return null;
  }
}

/**
 * Load cognitive insights with superhuman data included.
 */
export async function loadCognitiveInsightsWithSuperhuman(
  baseData: CognitiveInsightsData
): Promise<CognitiveInsightsData> {
  const superhuman = await fetchSuperhumanInsights();

  if (superhuman) {
    return {
      ...baseData,
      superhumanInsights: superhuman.insights,
      temporalContext: superhuman.temporalContext,
      topicAbsences: superhuman.topicAbsences,
    };
  }

  return baseData;
}
