/**
 * Marketplace UI
 *
 * Thin facade orchestrating the modal lifecycle and delegating rendering,
 * actions, and detail views to modular submodules under ./marketplace/.
 *
 * @module marketplace.ui
 */

import { DURATION } from '../config/animation-constants.js';
import { marketplaceService } from '../services/marketplace.service.js';
import { createLogger } from '../utils/logger.js';
import {
  handleAgentAction,
  handleEmployeeCardClick,
  handleRosterAction,
} from './marketplace/actions.js';
import {
  renderBrowseTab,
  renderCreationsTab,
  renderInstalledTab,
} from './marketplace/tab-renderers.js';
import { showAgentDetail } from './marketplace/detail-panel.js';
import { attachModalEventListeners, buildMarketplaceModalHtml } from './marketplace/modal-shell.js';
import {
  cleanupOrphanedElements,
  runtimeState,
  setLoading,
  showEmpty,
  updateTabs,
} from './marketplace/runtime-state.js';
import { getMarketplaceStyles } from './marketplace/styles/index.js';
import { debounce } from './marketplace/utils.js';
import { soundUI } from './sound.ui.js';

const log = createLogger('Marketplace');
const MARKETPLACE_CREATOR_URL = 'https://ferni.ai/marketplace';

/** Check if marketplace is loading. */
export function isMarketplaceLoading(): boolean {
  return runtimeState.isLoading;
}

async function refreshContent(): Promise<void> {
  if (!runtimeState.modal) return;

  setLoading(true);

  try {
    if (runtimeState.currentTab === 'browse') {
      await renderBrowseTab();
    } else if (runtimeState.currentTab === 'installed') {
      await renderInstalledTab();
    } else if (runtimeState.currentTab === 'creations') {
      await renderCreationsTab(closeMarketplace, refreshContent);
    }
  } catch (err) {
    log.error('❌ Marketplace: Failed to refresh content:', err);
    showEmpty();
  } finally {
    setLoading(false);
  }
}

function ensureModalExists(): HTMLElement {
  if (runtimeState.modal && document.body.contains(runtimeState.modal)) {
    return runtimeState.modal;
  }

  cleanupOrphanedElements();

  const modal = document.createElement('div');
  modal.id = 'marketplaceModal';
  modal.className = 'marketplace-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-labelledby', 'marketplace-title');
  modal.setAttribute('aria-modal', 'true');
  modal.innerHTML = buildMarketplaceModalHtml(MARKETPLACE_CREATOR_URL);

  runtimeState.modal = modal;

  attachModalEventListeners(modal, {
    closeMarketplace,
    refreshContent,
    onRosterAction: (action, personaId) => handleRosterAction(action, personaId, refreshContent),
    onEmployeeCardClick: (personaId) => handleEmployeeCardClick(personaId, closeMarketplace),
    onAgentAction: (agentId, isUninstall) => handleAgentAction(agentId, isUninstall, refreshContent),
    onShowAgentDetail: (agentId) =>
      showAgentDetail(agentId, (id, isUninstall) =>
        handleAgentAction(id, isUninstall, refreshContent)
      ),
  });

  const searchInput = modal.querySelector<HTMLInputElement>('.marketplace-search-input');
  searchInput?.addEventListener(
    'input',
    debounce((e: unknown) => {
      const input = (e as Event).target as HTMLInputElement;
      runtimeState.searchQuery = input.value.trim();
      void refreshContent();
    }, DURATION.SLOW)
  );

  const categorySelect = modal.querySelector<HTMLSelectElement>('.marketplace-category-select');
  categorySelect?.addEventListener('change', (e: Event) => {
    const select = e.target as HTMLSelectElement;
    runtimeState.currentCategory = select.value || null;
    void refreshContent();
  });

  if (!document.getElementById('marketplace-styles')) {
    const styleSheet = document.createElement('style');
    styleSheet.id = 'marketplace-styles';
    styleSheet.textContent = getMarketplaceStyles();
    document.head.appendChild(styleSheet);
  }

  document.body.appendChild(modal);
  return modal;
}

/** Open the marketplace modal. */
export async function openMarketplace(): Promise<void> {
  const modal = ensureModalExists();

  runtimeState.currentTab = 'browse';
  runtimeState.searchQuery = '';
  runtimeState.currentCategory = null;

  updateTabs();

  modal.classList.add('open');
  document.body.style.overflow = 'hidden';

  soundUI.play('switch');

  const firstFocusable = modal.querySelector<HTMLElement>('button, input, select');
  firstFocusable?.focus();

  await marketplaceService.syncInstalledAgents();
  await refreshContent();
}

/** Close the marketplace modal. */
export function closeMarketplace(): void {
  if (!runtimeState.modal) return;

  runtimeState.modal.classList.remove('open');
  document.body.style.overflow = '';

  soundUI.play('switch');
}

/** Toggle marketplace visibility. */
export function toggleMarketplace(): void {
  if (runtimeState.modal?.classList.contains('open')) {
    closeMarketplace();
  } else {
    void openMarketplace();
  }
}

export const marketplaceUI = {
  open: openMarketplace,
  close: closeMarketplace,
  toggle: toggleMarketplace,
};

export default marketplaceUI;
