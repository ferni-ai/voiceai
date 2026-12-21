/**
 * Marketplace Modal Shell & Event Delegation
 *
 * Builds the marketplace modal markup and binds delegated click/touch/keyboard handlers.
 *
 * @module marketplace/modal-shell
 */

import { isCustomAgentsUiOn } from '../../config/custom-agents-ui-flag.js';
import { t } from '../../i18n/index.js';
import { runtimeState, updateTabs, type ActiveMarketplaceTab } from './runtime-state.js';

export interface ModalShellHandlers {
  closeMarketplace: () => void;
  refreshContent: () => Promise<void>;
  onRosterAction: (action: 'add' | 'remove', personaId: string) => Promise<void>;
  onEmployeeCardClick: (personaId: string) => Promise<void>;
  onAgentAction: (agentId: string, isUninstall: boolean) => Promise<void>;
  onShowAgentDetail: (agentId: string) => Promise<void>;
}

/** Build the modal shell innerHTML. */
export function buildMarketplaceModalHtml(creatorUrl: string): string {
  return `
    <div class="marketplace-backdrop" data-action="close"></div>
    <div class="marketplace-container">
      <header class="marketplace-header">
        <div class="marketplace-title-row">
          <h2 id="marketplace-title" class="marketplace-title">
            ${t('marketplace.title')}
          </h2>
          <button class="marketplace-close" data-action="close" aria-label="${t('common.close')}">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        <p class="marketplace-subtitle">${t('marketplace.subtitle')}</p>

        <div class="marketplace-tabs">
          <button class="marketplace-tab active" data-tab="browse">
            ${t('marketplace.tabs.discover')}
          </button>
          <button class="marketplace-tab" data-tab="installed">
            ${t('marketplace.tabs.yourTeam')}
          </button>
          ${
            isCustomAgentsUiOn()
              ? `<button class="marketplace-tab" data-tab="creations">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 4px;">
              <line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line>
            </svg>
            ${t('marketplace.tabs.myCreations')}
          </button>`
              : ''
          }
        </div>

        <div class="marketplace-search" data-tab-content="browse">
          <div class="search-input-wrapper">
            <svg class="search-icon" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="11" cy="11" r="8"></circle>
              <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
            </svg>
            <input
              type="search"
              class="marketplace-search-input"
              placeholder="${t('placeholders.marketplaceSearch')}"
              aria-label="${t('accessibility.searchCoaches')}"
            >
          </div>
          <select class="marketplace-category-select" aria-label="${t('accessibility.filterBySpecialty')}">
            <option value="">${t('marketplace.specialties.all')}</option>
            <option value="mentorship">${t('marketplace.specialties.mentorship')}</option>
            <option value="finance">${t('marketplace.specialties.finance')}</option>
            <option value="health">${t('marketplace.specialties.health')}</option>
            <option value="productivity">${t('marketplace.specialties.productivity')}</option>
            <option value="lifestyle">${t('marketplace.specialties.lifestyle')}</option>
            <option value="education">${t('marketplace.specialties.education')}</option>
            <option value="entertainment">${t('marketplace.specialties.entertainment')}</option>
          </select>
        </div>
      </header>

      <main class="marketplace-content">
        <div class="marketplace-loading">
          <div class="marketplace-spinner"></div>
          <span>${t('marketplace.loadingCoaches')}</span>
        </div>
        <div class="marketplace-grid" role="list" aria-label="${t('accessibility.availableCoaches')}"></div>
        <div class="marketplace-empty">
          <div class="empty-illustration">
            <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" opacity="0.4">
              <circle cx="12" cy="12" r="10"></circle>
              <path d="M8 12h8"></path>
              <path d="M12 8v8"></path>
            </svg>
          </div>
          <p class="empty-title">${t('marketplace.noMatches')}</p>
          <p class="empty-hint">${t('marketplace.noMatchesHint')}</p>
        </div>
      </main>

      <footer class="marketplace-footer">
        <a href="${creatorUrl}" target="_blank" rel="noopener noreferrer" class="marketplace-creator-link">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3l1.912 5.813a2 2 0 0 0 1.275 1.275L21 12l-5.813 1.912a2 2 0 0 0-1.275 1.275L12 21l-1.912-5.813a2 2 0 0 0-1.275-1.275L3 12l5.813-1.912a2 2 0 0 0 1.275-1.275L12 3z"/>
            <path d="M5 3v4"/><path d="M3 5h4"/>
            <path d="M19 17v4"/><path d="M17 19h4"/>
          </svg>
          ${t('marketplace.becomeCreator')}
        </a>
        <span class="marketplace-powered-by">${t('marketplace.poweredBy')}</span>
      </footer>
    </div>
  `;
}

function dispatchPointerAction(
  e: Event,
  target: HTMLElement,
  isTouch: boolean,
  handlers: ModalShellHandlers
): void {
  const prevent = () => {
    if (isTouch) e.preventDefault();
  };

  if (target.closest('[data-action="close"]')) {
    prevent();
    handlers.closeMarketplace();
    return;
  }

  const tab = target.closest<HTMLElement>('[data-tab]');
  if (tab) {
    prevent();
    const tabName = tab.dataset.tab as ActiveMarketplaceTab;
    if (tabName !== runtimeState.currentTab) {
      runtimeState.currentTab = tabName;
      updateTabs();
      void handlers.refreshContent();
    }
    return;
  }

  const rosterActionBtn = target.closest<HTMLElement>('[data-roster-action]');
  if (rosterActionBtn) {
    if (isTouch) e.preventDefault();
    else e.stopPropagation();
    const action = rosterActionBtn.dataset.rosterAction;
    const personaId = rosterActionBtn.dataset.personaId;
    if (action && personaId) {
      void handlers.onRosterAction(action as 'add' | 'remove', personaId);
    }
    return;
  }

  const employeeCard = target.closest<HTMLElement>('.employee-card');
  if (employeeCard) {
    prevent();
    const personaId = employeeCard.dataset.persona;
    if (personaId) void handlers.onEmployeeCardClick(personaId);
    return;
  }

  const leaderCard = target.closest<HTMLElement>('.leader-card');
  if (leaderCard) {
    prevent();
    const personaId = leaderCard.querySelector('[data-persona]')?.getAttribute('data-persona');
    if (personaId === 'ferni') void handlers.onEmployeeCardClick(personaId);
    return;
  }

  const actionBtn = target.closest<HTMLElement>('.agent-action');
  if (actionBtn) {
    prevent();
    const agentId = actionBtn.dataset.agentId;
    if (agentId) void handlers.onAgentAction(agentId, actionBtn.classList.contains('uninstall'));
    return;
  }

  const agentCard = target.closest<HTMLElement>('.marketplace-agent');
  if (agentCard && !target.closest('.agent-action')) {
    prevent();
    const agentId = agentCard.dataset.agentId;
    if (agentId) void handlers.onShowAgentDetail(agentId);
  }
}

/** Attach click, touch, and escape keydown handlers to the marketplace modal. */
export function attachModalEventListeners(modal: HTMLElement, handlers: ModalShellHandlers): void {
  modal.addEventListener('click', (e) => {
    dispatchPointerAction(e, e.target as HTMLElement, false, handlers);
  });

  modal.addEventListener(
    'touchend',
    (e: TouchEvent) => {
      if (e.touches && e.touches.length > 1) return;
      dispatchPointerAction(e, e.target as HTMLElement, true, handlers);
    },
    { passive: false }
  );

  modal.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') handlers.closeMarketplace();
  });
}
