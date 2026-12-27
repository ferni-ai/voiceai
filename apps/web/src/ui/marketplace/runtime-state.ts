/**
 * Marketplace Runtime State & DOM Helpers
 *
 * Shared mutable modal state and DOM view-state helpers for marketplace.ui.ts.
 *
 * @module marketplace/runtime-state
 */

import { DURATION } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { createTimeoutTracker } from '../../utils/tracked-timeout.js';
import { getCategoryLabel } from './constants.js';

export type ActiveMarketplaceTab = 'browse' | 'installed' | 'creations';

export const { trackedTimeout } = createTimeoutTracker();

export const ONE_DECIMAL = { minimumFractionDigits: 1, maximumFractionDigits: 1 } as const;

export const categoryLabel = (category: string): string =>
  t(`marketplace.specialties.${category}`, getCategoryLabel(category));

interface MarketplaceRuntimeState {
  modal: HTMLElement | null;
  currentTab: ActiveMarketplaceTab;
  currentCategory: string | null;
  searchQuery: string;
  isLoading: boolean;
}

export const runtimeState: MarketplaceRuntimeState = {
  modal: null,
  currentTab: 'browse',
  currentCategory: null,
  searchQuery: '',
  isLoading: false,
};

/** Clean up any orphaned modal elements from HMR reloads. */
export function cleanupOrphanedElements(): void {
  document.querySelectorAll('#marketplaceModal').forEach((el) => el.remove());
  document.querySelectorAll('.marketplace-modal').forEach((el) => el.remove());
  runtimeState.modal = null;
}

/** Announce a message to screen readers via ARIA live region. */
export function announceToScreenReader(message: string): void {
  const announcer = document.createElement('div');
  announcer.setAttribute('role', 'status');
  announcer.setAttribute('aria-live', 'polite');
  announcer.setAttribute('aria-atomic', 'true');
  announcer.style.cssText =
    'position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;';
  announcer.textContent = message;
  document.body.appendChild(announcer);
  trackedTimeout(() => announcer.remove(), DURATION.DRAMATIC);
}

/**
 * Show the empty state. `nobodyYet`: nobody can join yet at all, as opposed to a
 * search or category with no matches.
 */
export function showEmpty(nobodyYet = false): void {
  const modal = runtimeState.modal;
  const grid = modal?.querySelector('.marketplace-grid') as HTMLElement | null;
  const empty = modal?.querySelector('.marketplace-empty') as HTMLElement | null;
  const title = empty?.querySelector('.empty-title');
  const hint = empty?.querySelector('.empty-hint');
  if (title) title.textContent = t(nobodyYet ? 'marketplace.nobodyYet' : 'marketplace.noMatches');
  if (hint)
    hint.textContent = t(nobodyYet ? 'marketplace.nobodyYetHint' : 'marketplace.noMatchesHint');

  if (grid) grid.style.display = 'none';
  if (empty) empty.style.display = 'flex';
}

/** Set loading state with accessibility announcements. */
export function setLoading(loading: boolean): void {
  runtimeState.isLoading = loading;
  const modal = runtimeState.modal;
  const loadingEl = modal?.querySelector('.marketplace-loading') as HTMLElement | null;
  const gridEl = modal?.querySelector('.marketplace-grid') as HTMLElement | null;
  const emptyEl = modal?.querySelector('.marketplace-empty') as HTMLElement | null;

  modal?.setAttribute('aria-busy', loading ? 'true' : 'false');

  if (loading) {
    if (loadingEl) loadingEl.style.display = 'flex';
    if (gridEl) gridEl.style.display = 'none';
    if (emptyEl) emptyEl.style.display = 'none';
    announceToScreenReader(t('marketplace.announce.loading'));
  } else {
    if (loadingEl) loadingEl.style.display = 'none';
    announceToScreenReader(t('marketplace.announce.loaded'));
  }
}

/** Sync tab active classes and search bar visibility with runtimeState.currentTab. */
export function updateTabs(): void {
  const modal = runtimeState.modal;
  const tabs = modal?.querySelectorAll('.marketplace-tab');
  tabs?.forEach((tab) => {
    tab.classList.toggle('active', tab.getAttribute('data-tab') === runtimeState.currentTab);
  });

  const searchEl = modal?.querySelector('.marketplace-search') as HTMLElement | null;
  if (searchEl) {
    searchEl.style.display = runtimeState.currentTab === 'browse' ? 'flex' : 'none';
  }
}
