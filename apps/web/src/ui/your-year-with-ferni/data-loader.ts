/**
 * Data loading for "Your Year with Ferni" Visualization
 *
 * @module ui/your-year-with-ferni/data-loader
 */

import { apiGet } from '../../utils/api.js';
import { createLogger } from '../../utils/logger.js';
import type { YearData } from './types.js';

const log = createLogger('YourYearWithFerni');

export async function loadYearData(userId: string): Promise<YearData | null | 'error'> {
  try {
    const tz = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
    const response = await apiGet<YearData>(`/api/year-in-review/${userId}?tz=${tz}`);
    if (response.ok && response.data) {
      // Parse date strings to Date objects for consistency
      const data = response.data;
      return {
        ...data,
        startDate: new Date(data.startDate),
        emotionalJourney:
          data.emotionalJourney?.map((m) => ({
            ...m,
            date: new Date(m.date),
          })) ?? [],
        teamUnlocks: data.teamUnlocks ?? [],
        dreams:
          data.dreams?.map((d) => ({
            ...d,
            mentionedAt: new Date(d.mentionedAt),
          })) ?? [],
        milestones:
          data.milestones?.map((m) => ({
            ...m,
            date: new Date(m.date),
          })) ?? [],
        topTopics:
          data.topTopics?.map((topic) => ({
            ...topic,
            lastDiscussed: new Date(topic.lastDiscussed),
          })) ?? [],
      };
    }
    log.warn({ status: response.status, userId }, 'Year data request failed');
    return response.ok ? null : 'error'; // a failed load is not an empty year
  } catch (error) {
    log.warn({ error, userId }, 'Failed to load year data from API');
    return 'error';
  }
}
