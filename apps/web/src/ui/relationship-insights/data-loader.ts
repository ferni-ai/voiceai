/**
 * Data loader for Relationship Insights Dashboard UI
 *
 * @module ui/relationship-insights/data-loader
 */

import { apiFetch } from '../../utils/api-helpers.js';
import { createLogger } from '../../utils/logger.js';
import type { RelationshipInsightsData, RelationshipInsightsState } from './types.js';

const log = createLogger('RelationshipInsightsUI');

/**
 * Load GET /api/contacts/insights, which sends exactly RelationshipInsightsData
 * (src/services/contacts/relationship-insights-view.ts). A failure shows the
 * error state; made-up people are never shown in place of the user's own.
 */
export async function loadInsightsData(
  state: RelationshipInsightsState,
  render: () => void
): Promise<void> {
  state.isLoading = true;
  state.error = null;
  render();

  try {
    const response = await apiFetch('/api/contacts/insights');
    if (!response.ok) throw new Error(`Insights request failed (${response.status})`);
    state.data = (await response.json()) as RelationshipInsightsData;
  } catch (error) {
    log.error('Failed to load relationship insights:', error);
    state.data = null;
    state.error = "Couldn't load your relationship insights. Try again?";
  }
  state.isLoading = false;
  render();
}
