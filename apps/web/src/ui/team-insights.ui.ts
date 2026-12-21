/**
 * Team Insights UI
 *
 * Thin facade surfacing cross-persona insights from the Ferni team while
 * delegating API calls, WebSocket management, DOM views, and verbatim styles
 * to ./team-insights/.
 *
 * @module team-insights.ui
 */

import type { TeamInsight } from '../types/team-insight.js';
import { getUserId } from '../utils/api-helpers.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import {
  checkForNewTeamInsights,
  dispatchTriggerBadge,
  loadTeamInsightsIntoState,
  notifyHighPriorityInsight,
  refreshTeamInsights,
} from './team-insights/api.js';
import { createPersonaStyles } from './team-insights/icons.js';
import { createTeamInsightsPanelDom, renderTeamInsightsList } from './team-insights/panel-views.js';
import { getTeamInsightsEmptyStyles } from './team-insights/styles-empty.js';
import { getTeamInsightsListStyles } from './team-insights/styles-list.js';
import { getTeamInsightsPanelStyles } from './team-insights/styles-panel.js';
import type {
  TeamInsightsCssTokens,
  TeamInsightsPanelState,
  TeamStatus,
} from './team-insights/types.js';
import { isWebSocketSupported, TeamInsightsSocketClient } from './team-insights/websocket.js';

export type { TeamInsight, TeamStatus };

const log = createLogger('TeamInsightsUI');
const { clearAll: _clearAllTimeouts } = createTimeoutTracker();

const TEAM_INSIGHTS_CSS_TOKENS: TeamInsightsCssTokens = {
  c1: 'var(--persona-ferni, #4a6741)',
  c2: 'var(--persona-peter, #3a6b73)',
  c3: 'var(--persona-maya, #a67a6a)',
  c4: 'var(--persona-jordan, #c4856a)',
  c5: 'var(--persona-nayan, #8a7a6a)',
  c6: 'var(--persona-alex, #5a6b8a)',
  c7: 'rgba(44, 37, 32, 0.75)',
  c8: 'var(--color-bg-elevated, #faf6f0)',
  c9: 'var(--persona-ferni-tint, rgba(74, 103, 65, 0.12))',
  c10: 'var(--persona-color, var(--persona-ferni, #4a6741))',
  c11: 'var(--persona-ferni-secondary, #3d5a35)',
  c14: 'var(--color-bg-secondary, rgba(44, 37, 32, 0.03))',
  c15: 'var(--color-warning, #b8956a)',
  c16: 'var(--color-bg-elevated, #1a1a1e)',
  c17: 'rgba(74, 103, 65, 0.2)',
  c18: 'var(--color-bg-tertiary, rgba(255, 255, 255, 0.04))',
  c19: 'rgba(58, 107, 115, 0.12)',
  c20: 'rgba(255, 255, 255, 0.02)',
  c21: 'rgba(58, 107, 115, 0.2)',
  c22: 'rgba(0, 0, 0, 0.75)',
  c23: 'var(--color-bg-secondary, rgba(255, 255, 255, 0.06))',
  s1: '0 2px 8px rgba(0, 0, 0, 0.15)',
  s2: '0 0 0 0 currentColor',
  s3: '0 0 0 12px currentColor',
  s4: '0 4px 20px rgba(74, 103, 65, 0.3),\n        inset 0 1px 0 rgba(255, 255, 255, 0.15)',
  d1: '1s',
  d2: '4s',
  d3: '3s',
  d4: '20s',
  d5: '0ms',
  d6: '2s',
  f1: '10px',
  f2: '18px',
  f3: '14px',
  f4: '13px',
  f5: '12px',
  f6: '15px',
  f7: '11px',
};

const personaStyleConfig = createPersonaStyles(TEAM_INSIGHTS_CSS_TOKENS);

const state: TeamInsightsPanelState = {
  isOpen: false,
  insights: [],
  discoveries: [],
  teamStatus: null,
  isLoading: false,
  error: null,
  lastUpdated: null,
  hasNewInsights: false,
};

let panelElement: HTMLElement | null = null;
let isInitialized = false;
let pollInterval: ReturnType<typeof setInterval> | null = null;
let escapeHandlerRef: ((e: KeyboardEvent) => void) | null = null;

/** The signed-in user (Firebase UID, else the legacy device ID) to subscribe insights for. */
export function getUserIdFromPage(): string | null {
  return getUserId();
}

function renderInsightsList(): void {
  renderTeamInsightsList(panelElement, state, personaStyleConfig, {
    onClose: closePanel,
    onAcknowledged: (insightId) => {
      state.insights = state.insights.filter((i) => i.id !== insightId);
      state.discoveries = state.discoveries.filter((i) => i.id !== insightId);
      renderInsightsList();
      dispatchTriggerBadge(state);
    },
  });
}

function startPolling(): void {
  if (pollInterval) return;
  pollInterval = setInterval(() => {
    void checkForNewInsights();
  }, 5 * 60 * 1000);
  log.debug('Started polling for insights (WebSocket fallback)');
}

function stopPolling(): void {
  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = null;
  }
}

const socketClient = new TeamInsightsSocketClient({
  state,
  getUserId: getUserIdFromPage,
  onRenderList: renderInsightsList,
  onUpdateBadge: () => dispatchTriggerBadge(state),
  onShowNotification: (insight) => showInsightNotification(insight),
  onFallbackToPolling: startPolling,
});

function openPanel(): void {
  if (!panelElement) initTeamInsightsUI();
  if (!panelElement) return;

  state.isOpen = true;
  state.hasNewInsights = false;
  dispatchTriggerBadge(state);

  panelElement.setAttribute('aria-hidden', 'false');
  panelElement.classList.add('is-open');

  const isStale = !state.lastUpdated || Date.now() - state.lastUpdated > 60000;
  if (isStale) void loadTeamInsightsIntoState(state, renderInsightsList);
  else renderInsightsList();

  const closeBtn = panelElement.querySelector('.team-insights-close') as HTMLElement;
  closeBtn?.focus();

  log.debug('Team insights panel opened');
}

function closePanel(): void {
  if (!panelElement) return;

  state.isOpen = false;
  panelElement.setAttribute('aria-hidden', 'true');
  panelElement.classList.remove('is-open');

  const insightsBtn = document.getElementById('insightsTriggerBtn');
  insightsBtn?.focus();

  log.debug('Team insights panel closed');
}

function togglePanel(): void {
  if (state.isOpen) closePanel();
  else openPanel();
}

export function showInsightNotification(insight: TeamInsight): void {
  notifyHighPriorityInsight(state, insight);
}

export async function checkForNewInsights(): Promise<void> {
  await checkForNewTeamInsights(state, renderInsightsList, showInsightNotification);
}

function injectStyles(): void {
  if (document.getElementById('team-insights-styles')) return;

  const styleEl = document.createElement('style');
  styleEl.id = 'team-insights-styles';
  styleEl.textContent = `${getTeamInsightsPanelStyles(TEAM_INSIGHTS_CSS_TOKENS)}\n${getTeamInsightsEmptyStyles(TEAM_INSIGHTS_CSS_TOKENS)}\n${getTeamInsightsListStyles(TEAM_INSIGHTS_CSS_TOKENS)}`;
  document.head.appendChild(styleEl);
}

export function initTeamInsightsUI(): void {
  if (isInitialized) return;

  document.querySelectorAll('.team-insights-panel').forEach((el) => el.remove());
  document.querySelectorAll('.team-insights-trigger').forEach((el) => el.remove());
  injectStyles();

  panelElement = createTeamInsightsPanelDom(TEAM_INSIGHTS_CSS_TOKENS, {
    onClose: closePanel,
    onRefresh: () => void refreshTeamInsights(state, renderInsightsList),
  });
  document.body.appendChild(panelElement);

  escapeHandlerRef = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && state.isOpen) closePanel();
  };
  document.addEventListener('keydown', escapeHandlerRef);

  if (isWebSocketSupported()) {
    void socketClient.connect();
  } else {
    log.debug('WebSocket not supported in this environment, using polling');
    startPolling();
  }

  isInitialized = true;
  log.info('TeamInsightsUI initialized');
}

export function disposeTeamInsightsUI(): void {
  socketClient.disconnect();
  stopPolling();

  if (escapeHandlerRef) {
    document.removeEventListener('keydown', escapeHandlerRef);
    escapeHandlerRef = null;
  }

  _clearAllTimeouts();
  panelElement?.remove();
  panelElement = null;
  isInitialized = false;
  state.isOpen = false;
  state.isLoading = false;
  log.debug('TeamInsightsUI disposed');
}

export const teamInsightsUI = {
  init: initTeamInsightsUI,
  dispose: disposeTeamInsightsUI,
  open: openPanel,
  close: closePanel,
  toggle: togglePanel,
  refresh: () => refreshTeamInsights(state, renderInsightsList),
  showNotification: showInsightNotification,
  checkForNew: checkForNewInsights,
};
