/**
 * EvalOps Dashboard UI
 *
 * Thin facade orchestrating the EvalOps QA dashboard while delegating API
 * calls, tab renderers, listeners, and verbatim styles to ./evalops-dashboard/.
 *
 * @module EvalOpsDashboardUI
 */

import { DURATION } from '../config/animation-constants.js';
import type { AppState as _AppState } from '../state/app.state.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import { fetchEvalOpsDashboardData, runEvalOpsQuickCheck } from './evalops-dashboard/api.js';
import {
  attachDashboardContentListeners,
  attachDashboardShellListeners,
} from './evalops-dashboard/listeners.js';
import { getEvalOpsControlStyles } from './evalops-dashboard/styles-controls.js';
import { getEvalOpsShellStyles } from './evalops-dashboard/styles-shell.js';
import { getEvalOpsTabStyles } from './evalops-dashboard/styles-tabs.js';
import type { DashboardState, EvalOpsCssTokens } from './evalops-dashboard/types.js';
import {
  createDashboardHTML,
  renderErrorHtml,
  renderLoadingHtml,
  renderOverviewTab,
  renderPersonasTab,
} from './evalops-dashboard/views-main.js';
import {
  renderConfigTab,
  renderFlaggedTab,
  renderScenariosTab,
} from './evalops-dashboard/views-tabs.js';
import { toast } from './whisper.ui.js';

const log = createLogger('EvalOpsDashboard');
const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

const EVALOPS_CSS_TOKENS: EvalOpsCssTokens = {
  c1: 'var(--color-utility-backdrop, rgba(44, 37, 32, 0.75))',
  c2: 'var(--shadow-2xl, 0 25px 50px -12px rgba(0,0,0,0.25))',
  c3: 'var(--color-border, rgba(0,0,0,0.1))',
  c4: 'var(--color-background-hover, rgba(0,0,0,0.05))',
  c5: 'var(--shadow-sm, 0 1px 2px rgba(0,0,0,0.05))',
  c6: 'var(--persona-primary)',
  c7: 'var(--persona-tint, rgba(74, 103, 65, 0.1))',
  c8: 'var(--color-border, rgba(0,0,0,0.05))',
  c9: 'var(--persona-tint, rgba(74, 103, 65, 0.15))',
  d1: '0.8s',
  f1: '11px',
  f2: '20px',
  f3: '14px',
  f4: '13px',
  f5: '24px',
  f6: '12px',
  f7: '16px',
  f8: '18px',
};

let container: HTMLElement | null = null;
let isVisible = false;
const state: DashboardState = {
  activeTab: 'overview',
  personaHealth: [],
  scenarioResults: [],
  flaggedResponses: [],
  config: {
    enabled: true,
    sampleRate: 5,
    evaluatorModel: 'claude-3-5-sonnet',
    minPerPersonaPerDay: 10,
    maxPerDay: 500,
  },
  loading: false,
  error: null,
  lastRefresh: null,
};

function fetchDashboardData(): Promise<void> {
  return fetchEvalOpsDashboardData(state, renderContent);
}

function toggleEvaluation(enabled: boolean): void {
  state.config.enabled = enabled;
  localStorage.setItem('evalops_enabled', String(enabled));
  renderContent();
  toast.info(enabled ? 'Evaluation enabled' : 'Evaluation disabled');
}

function updateSampleRate(rate: number): void {
  state.config.sampleRate = rate;
  localStorage.setItem('evalops_sample_rate', String(rate));
  renderContent();
  toast.info(`Sample rate set to ${rate}%`);
}

function renderContent(): void {
  const contentEl = document.getElementById('evalops-content');
  if (!contentEl) return;

  if (state.loading) {
    contentEl.innerHTML = renderLoadingHtml();
    return;
  }

  if (state.error) {
    contentEl.innerHTML = renderErrorHtml(state.error);
    return;
  }

  switch (state.activeTab) {
    case 'overview':
      contentEl.innerHTML = renderOverviewTab(state);
      break;
    case 'personas':
      contentEl.innerHTML = renderPersonasTab(state);
      break;
    case 'scenarios':
      contentEl.innerHTML = renderScenariosTab(state);
      break;
    case 'flagged':
      contentEl.innerHTML = renderFlaggedTab(state);
      break;
    case 'config':
      contentEl.innerHTML = renderConfigTab(state);
      break;
  }

  attachDashboardContentListeners({
    onToggleEvaluation: toggleEvaluation,
    onUpdateSampleRate: updateSampleRate,
    onRunQuickCheck: (personaId, response) => void runEvalOpsQuickCheck(personaId, response),
  });
}

function handleKeydown(e: KeyboardEvent): void {
  if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === 'E') {
    e.preventDefault();
    if (isVisible) hideEvalOpsDashboard();
    else showEvalOpsDashboard();
  }

  if (e.key === 'Escape' && isVisible) {
    hideEvalOpsDashboard();
  }
}

function injectStyles(): void {
  if (document.getElementById('evalops-dashboard-styles')) return;

  const style = document.createElement('style');
  style.id = 'evalops-dashboard-styles';
  style.textContent = `${getEvalOpsShellStyles(EVALOPS_CSS_TOKENS)}\n${getEvalOpsControlStyles(EVALOPS_CSS_TOKENS)}\n${getEvalOpsTabStyles(EVALOPS_CSS_TOKENS)}`;
  document.head.appendChild(style);
}

export function showEvalOpsDashboard(): void {
  if (isVisible) return;

  document.querySelectorAll('.evalops-container').forEach((el) => el.remove());

  container = document.createElement('div');
  container.className = 'evalops-container';
  container.innerHTML = createDashboardHTML(state);
  document.body.appendChild(container);

  injectStyles();

  attachDashboardShellListeners(container, {
    onClose: hideEvalOpsDashboard,
    onRefresh: () => void fetchDashboardData(),
    onSelectTab: (tab) => {
      state.activeTab = tab;
      renderContent();
    },
    onKeydown: handleKeydown,
  });

  void fetchDashboardData();

  requestAnimationFrame(() => {
    container?.classList.add('evalops-container--visible');
  });

  isVisible = true;
  log.info('EvalOps dashboard opened');
}

export function hideEvalOpsDashboard(): void {
  if (!isVisible || !container) return;

  container.classList.remove('evalops-container--visible');

  trackedTimeout(() => {
    container?.remove();
    container = null;
    isVisible = false;
  }, DURATION.SLOW);

  document.removeEventListener('keydown', handleKeydown);
  log.info('EvalOps dashboard closed');
}

export function isEvalOpsDashboardVisible(): boolean {
  return isVisible;
}

if (typeof window !== 'undefined') {
  (window as unknown as Record<string, unknown>).evalopsDashboard = {
    show: showEvalOpsDashboard,
    hide: hideEvalOpsDashboard,
    refresh: fetchDashboardData,
    runQuickCheck: runEvalOpsQuickCheck,
  };
}

export function initEvalOpsDashboard(): void {
  const savedEnabled = localStorage.getItem('evalops_enabled');
  const savedRate = localStorage.getItem('evalops_sample_rate');

  if (savedEnabled !== null) {
    state.config.enabled = savedEnabled === 'true';
  }
  if (savedRate !== null) {
    state.config.sampleRate = parseInt(savedRate, 10);
  }

  document.addEventListener('keydown', handleKeydown);
  log.info('EvalOps dashboard initialized (Cmd/Ctrl+Shift+E to open)');
}
