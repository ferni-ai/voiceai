/**
 * Semantic Intelligence Panel - "What I've Noticed"
 *
 * A rich, story-driven visualization of Ferni's superhuman insights.
 * This is the showcase of the "Better Than Human" promise - showing users
 * what Ferni understands about them that no human friend could.
 *
 * TABS:
 * 1. Insights - Proactive observations with persona attribution
 * 2. Deep Analysis - Pattern mining and predictive insights
 * 3. Following Up - Open loops Ferni is tracking
 * 4. Remembering - What Ferni holds in memory for you
 * 5. Your People - Relationship network summary
 * 6. Your Patterns - Temporal and behavioral patterns
 * 7. Your Growth - Coaching insights and learning style
 * 8. Your Journey - Self-awareness and values alignment
 *
 * @module ui/semantic-intelligence-panel
 */

import { DURATION } from '../config/animation-constants.js';
import { createLogger } from '../utils/logger.js';
import { t } from '../i18n/index.js';
import {
  getCurrentTab,
  loadTabData,
  renderCurrentTabContent,
  setCurrentTab,
} from './semantic-intelligence/controller.js';
import { injectSemanticPanelStyles } from './semantic-intelligence/styles.js';
import type { TabId } from './semantic-intelligence/types.js';

const log = createLogger('SemanticIntelligencePanel');

let container: HTMLElement | null = null;

function updateContent(): void {
  const contentEl = container?.querySelector('.semantic-panel-content');
  if (contentEl) {
    contentEl.innerHTML = renderCurrentTabContent();
  }
}

function updateTabs(): void {
  const activeTab = getCurrentTab();
  container?.querySelectorAll('.semantic-tab').forEach((tab) => {
    const tabId = tab.getAttribute('data-tab') as TabId;
    tab.classList.toggle('active', tabId === activeTab);
  });
}

function renderPanelShell(): string {
  return `
    <div class="semantic-panel-card">
      <div class="semantic-panel-header">
        <div class="semantic-panel-title">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M9.5 2A2.5 2.5 0 0 1 12 4.5v15a2.5 2.5 0 0 1-4.96.44 2.5 2.5 0 0 1-2.96-3.08 3 3 0 0 1-.34-5.58 2.5 2.5 0 0 1 1.32-4.24 2.5 2.5 0 0 1 1.98-3A2.5 2.5 0 0 1 9.5 2Z"/>
            <path d="M14.5 2A2.5 2.5 0 0 0 12 4.5v15a2.5 2.5 0 0 0 4.96.44 2.5 2.5 0 0 0 2.96-3.08 3 3 0 0 0 .34-5.58 2.5 2.5 0 0 0-1.32-4.24 2.5 2.5 0 0 0-1.98-3A2.5 2.5 0 0 0 14.5 2Z"/>
          </svg>
          What I've Noticed
        </div>
        <button class="semantic-panel-close" aria-label="${t('accessibility.close')}">
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"/>
            <line x1="6" y1="6" x2="18" y2="18"/>
          </svg>
        </button>
      </div>
      <div class="semantic-panel-tabs">
        <button class="semantic-tab active" data-tab="insights">Insights</button>
        <button class="semantic-tab" data-tab="deepanalysis">Deep Analysis</button>
        <button class="semantic-tab" data-tab="loops">Following Up</button>
        <button class="semantic-tab" data-tab="commitments">Remembering</button>
        <button class="semantic-tab" data-tab="relationships">Your People</button>
        <button class="semantic-tab" data-tab="patterns">Your Patterns</button>
        <button class="semantic-tab" data-tab="coaching">Your Growth</button>
        <button class="semantic-tab" data-tab="awareness">Your Journey</button>
      </div>
      <div class="semantic-panel-content">
        <div class="semantic-loading">Just a moment...</div>
      </div>
    </div>
  `;
}

export function showSemanticIntelligencePanel(): void {
  injectSemanticPanelStyles();

  // Remove existing
  const existing = document.querySelector('.semantic-panel');
  if (existing) {
    existing.remove();
  }

  // Create container
  container = document.createElement('div');
  container.className = 'semantic-panel';
  container.innerHTML = renderPanelShell();

  // Event listeners
  container
    .querySelector('.semantic-panel-close')
    ?.addEventListener('click', hideSemanticIntelligencePanel);
  container.addEventListener('click', (e) => {
    if (e.target === container) {
      hideSemanticIntelligencePanel();
    }
  });

  container.querySelectorAll('.semantic-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const tabId = tab.getAttribute('data-tab') as TabId;
      setCurrentTab(tabId);
      updateTabs();
      void loadTabData(tabId, updateContent);
    });
  });

  // Handle escape key
  const handleEscape = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      hideSemanticIntelligencePanel();
      document.removeEventListener('keydown', handleEscape);
    }
  };
  document.addEventListener('keydown', handleEscape);

  document.body.appendChild(container);
  updateTabs();

  // Animate in
  requestAnimationFrame(() => {
    container?.classList.add('visible');
    void loadTabData(getCurrentTab(), updateContent);
  });

  log.debug('Semantic intelligence panel shown');
}

export function hideSemanticIntelligencePanel(): void {
  if (!container) return;

  container.classList.remove('visible');

  setTimeout(() => {
    container?.remove();
    container = null;
  }, DURATION.SLOW);

  log.debug('Semantic intelligence panel hidden');
}

export function isSemanticIntelligencePanelVisible(): boolean {
  return container?.classList.contains('visible') ?? false;
}
