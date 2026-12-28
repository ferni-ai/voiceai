/**
 * Team Insights API & Data Operations
 *
 * Fetches, validates, and reconciles team insights, discoveries, badge counts,
 * and background polling checks.
 *
 * @module team-insights/api
 */

import { t, tIfComplete } from '../../i18n/index.js';
import { parseTeamInsights } from '../../services/cross-team-insight-mapper.js';
import type { TeamInsight } from '../../types/team-insight.js';
import { getApiHeadersAsync } from '../../utils/api-helpers.js';
import { createLogger } from '../../utils/logger.js';
import { toast } from '../whisper.ui.js';
import { capitalize } from './panel-views.js';
import type { TeamInsightsPanelState, TeamInsightsResponse, TeamStatus } from './types.js';

const log = createLogger('TeamInsightsUI');

export function dispatchTriggerBadge(state: TeamInsightsPanelState): void {
  const count = state.hasNewInsights ? state.insights.filter((i) => i.isNew).length || 1 : 0;
  document.dispatchEvent(new CustomEvent('ferni:team-insights-badge', { detail: { count } }));
}

export async function fetchTeamInsights(): Promise<TeamInsightsResponse> {
  try {
    const headers = await getApiHeadersAsync();
    const response = await fetch('/api/team-insights', {
      headers,
      credentials: 'include',
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch insights: ${response.status}`);
    }

    const data = (await response.json()) as {
      insights?: unknown;
      discoveries?: unknown;
      teamStatus: TeamStatus;
    };
    const discoveries = parseTeamInsights(
      data.discoveries ?? [],
      'GET /api/team-insights discoveries'
    );
    return {
      ...data,
      insights: parseTeamInsights(data.insights, 'GET /api/team-insights'),
      discoveries,
    };
  } catch (err) {
    log.warn({ error: String(err) }, 'Failed to fetch team insights');
    throw err;
  }
}

export async function loadTeamInsightsIntoState(
  state: TeamInsightsPanelState,
  renderList: () => void
): Promise<void> {
  state.isLoading = true;
  state.error = null;
  renderList();

  try {
    const data = await fetchTeamInsights();
    state.insights = data.insights;
    state.discoveries = data.discoveries;
    state.teamStatus = data.teamStatus;
    state.lastUpdated = Date.now();
    state.isLoading = false;
    renderList();
  } catch (err) {
    state.error = String(err);
    state.isLoading = false;
    renderList();
  }
}

export function notifyHighPriorityInsight(
  state: TeamInsightsPanelState,
  insight: TeamInsight
): void {
  if (!state.insights.some((i) => i.id === insight.id)) state.insights.unshift(insight);
  state.hasNewInsights = true;
  dispatchTriggerBadge(state);
  const message = tIfComplete('toasts.teamInsight', {
    source: capitalize(insight.source),
    summary: insight.summary,
  });
  if (message) toast.show({ message, type: 'info', defer: true });
  log.info(
    { insightId: insight.id, source: insight.source, toasted: Boolean(message) },
    'Insight notification'
  );
}

export async function checkForNewTeamInsights(
  state: TeamInsightsPanelState,
  renderList: () => void,
  onNotify: (insight: TeamInsight) => void
): Promise<void> {
  try {
    const data = await fetchTeamInsights();
    const newHighPriority = data.insights.filter(
      (i) =>
        (i.priority === 'high' || i.priority === 'critical') &&
        !state.insights.some((existing) => existing.id === i.id)
    );

    if (newHighPriority.length > 0) {
      state.hasNewInsights = true;
      dispatchTriggerBadge(state);
      const mostImportant = newHighPriority[0];
      if (mostImportant) onNotify(mostImportant);
    }

    state.insights = data.insights;
    state.teamStatus = data.teamStatus;
    state.lastUpdated = Date.now();

    if (state.isOpen) renderList();
  } catch (err) {
    log.warn({ error: String(err) }, 'Failed to check for new insights');
  }
}

export async function refreshTeamInsights(
  state: TeamInsightsPanelState,
  renderList: () => void
): Promise<void> {
  await loadTeamInsightsIntoState(state, renderList);
  if (!state.error) toast.success(t('toasts.insightsUpdated'));
}
