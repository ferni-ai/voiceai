/**
 * Marketplace Admin Review Queue UI
 *
 * Thin facade orchestrating the admin moderation panel and delegating API
 * calls, icons, HTML view builders, and verbatim styles to
 * ./marketplace-admin/.
 *
 * @module marketplace-admin.ui
 */

import { DURATION } from '../config/animation-constants.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import {
  approveMarketplaceItem,
  fetchAdminData,
  moderateMarketplaceReview,
  rejectMarketplaceItem,
} from './marketplace-admin/api.js';
import { getMarketplaceAdminContentStyles } from './marketplace-admin/styles-content.js';
import { getMarketplaceAdminShellStyles } from './marketplace-admin/styles-shell.js';
import type {
  AdminSession,
  AdminState,
  MarketplaceAdminCssTokens,
} from './marketplace-admin/types.js';
import {
  bindItemActions,
  buildAdminShellHtml,
  buildLoadErrorHtml,
  buildQueueHtml,
  buildReviewsHtml,
  buildStatsHtml,
} from './marketplace-admin/views.js';
import { toast } from './whisper.ui.js';

const log = createLogger('MarketplaceAdminUI');
const { trackedTimeout, clearAll: _clearAllTimeouts } = createTimeoutTracker();

const MARKETPLACE_ADMIN_CSS_TOKENS: MarketplaceAdminCssTokens = {
  errorMutedColor: 'var(--color-text-muted, #9a8f85)',
  backdropBg: 'rgba(44, 37, 32, 0.75)',
  tagBgTransition: 'background 0.15s ease-out',
  fs075: '0.75rem',
  fs08125: '0.8125rem',
  fs0875: '0.875rem',
  fs09375: '0.9375rem',
  fs125: '1.25rem',
  fs150: '1.5rem',
  fs250: '2.5rem',
};

const state: AdminState = {
  queue: [],
  pendingReviews: [],
  stats: {
    items: { total: 0, verified: 0, pending: 0 },
    pendingReviews: 0,
  },
  loading: false,
  loadError: false,
  activeTab: 'queue',
  selectedItem: null,
};

let container: HTMLElement | null = null;
let adminSession: AdminSession | null = null;

function cleanupOrphanedElements(): void {
  document.querySelectorAll('.marketplace-admin-panel').forEach((el) => el.remove());
  document.querySelectorAll('#marketplace-admin-styles').forEach((el) => el.remove());
}

export async function openAdminQueue(session: AdminSession): Promise<void> {
  adminSession = session;
  state.loading = true;

  cleanupOrphanedElements();
  injectStyles();

  container = createContainer();
  document.body.appendChild(container);

  requestAnimationFrame(() => {
    container?.classList.add('visible');
  });

  await loadData();
  renderPanel();
  state.loading = false;
}

export function closeAdminQueue(): void {
  if (!container) return;

  container.classList.remove('visible');
  trackedTimeout(() => {
    container?.remove();
    container = null;
  }, DURATION.SLOW);
}

async function loadData(): Promise<void> {
  if (!adminSession) return;

  try {
    const data = await fetchAdminData(adminSession);
    if (data.queue) state.queue = data.queue;
    if (data.pendingReviews) state.pendingReviews = data.pendingReviews;
    if (data.stats) state.stats = data.stats;

    log.debug('Admin data loaded:', {
      queue: state.queue.length,
      reviews: state.pendingReviews.length,
    });
  } catch (error) {
    log.error('Failed to load admin data:', error);
    state.loadError = true;
    toast.error("Couldn't load the queue. Try refreshing?");
  }
}

function createContainer(): HTMLElement {
  const el = document.createElement('div');
  el.className = 'marketplace-admin-panel';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.setAttribute('aria-label', 'Marketplace Admin');
  el.innerHTML = buildAdminShellHtml(state);

  el.querySelector('.admin-backdrop')?.addEventListener('click', closeAdminQueue);
  el.querySelector('.admin-close')?.addEventListener('click', closeAdminQueue);

  el.querySelectorAll('.admin-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const tabName = (tab as HTMLElement).dataset.tab as 'queue' | 'reviews' | 'stats';
      state.activeTab = tabName;
      updateTabs();
      renderPanel();
    });
  });

  el.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape') closeAdminQueue();
  });

  return el;
}

function updateTabs(): void {
  if (!container) return;

  container.querySelectorAll('.admin-tab').forEach((tab) => {
    const tabName = (tab as HTMLElement).dataset.tab;
    tab.classList.toggle('admin-tab--active', tabName === state.activeTab);
    tab.setAttribute('aria-selected', String(tabName === state.activeTab));
  });
}

function renderPanel(): void {
  if (!container) return;

  const content = container.querySelector('.admin-content');
  if (!content) return;

  if (state.loadError) {
    content.innerHTML = buildLoadErrorHtml(MARKETPLACE_ADMIN_CSS_TOKENS);
    content.querySelector('button')?.addEventListener('click', () => {
      state.loadError = false;
      void loadData().then(() => renderPanel());
    });
    return;
  }

  switch (state.activeTab) {
    case 'queue':
      renderQueue(content);
      break;
    case 'reviews':
      renderReviews(content);
      break;
    case 'stats':
      content.innerHTML = buildStatsHtml(state.stats);
      break;
  }
}

function renderQueue(content: Element): void {
  content.innerHTML = buildQueueHtml(state.queue);
  if (state.queue.length === 0) return;
  bindItemActions(
    content,
    'approve',
    'reject',
    'itemId',
    (id) => void handleApprove(id),
    (id) => void handleReject(id)
  );
}

function renderReviews(content: Element): void {
  content.innerHTML = buildReviewsHtml(state.pendingReviews);
  if (state.pendingReviews.length === 0) return;
  bindItemActions(
    content,
    'approve-review',
    'reject-review',
    'reviewId',
    (id) => void handleModerateReview(id, 'approved'),
    (id) => void handleModerateReview(id, 'rejected')
  );
}

async function handleApprove(itemId: string): Promise<void> {
  if (!adminSession) return;
  try {
    const res = await approveMarketplaceItem(adminSession, itemId);
    if (res.ok) {
      toast.success('Item approved!');
      state.queue = state.queue.filter((i) => i.id !== itemId);
      renderPanel();
    } else {
      toast.error(res.error ?? "Couldn't approve that one");
    }
  } catch (error) {
    log.error('Failed to approve item:', error);
    toast.error("Couldn't approve that. Try again?");
  }
}

async function handleReject(itemId: string): Promise<void> {
  if (!adminSession) return;
  const reason = prompt('Enter rejection reason:');
  if (!reason) return;

  try {
    const res = await rejectMarketplaceItem(adminSession, itemId, reason);
    if (res.ok) {
      toast.success('Item rejected');
      state.queue = state.queue.filter((i) => i.id !== itemId);
      renderPanel();
    } else {
      toast.error(res.error ?? "Couldn't reject that one");
    }
  } catch (error) {
    log.error('Failed to reject item:', error);
    toast.error("Couldn't reject that. Try again?");
  }
}

async function handleModerateReview(
  reviewId: string,
  decision: 'approved' | 'rejected'
): Promise<void> {
  if (!adminSession) return;
  try {
    const res = await moderateMarketplaceReview(adminSession, reviewId, decision);
    if (res.ok) {
      toast.success(`Review ${decision}`);
      state.pendingReviews = state.pendingReviews.filter((r) => r.id !== reviewId);
      renderPanel();
    } else {
      toast.error(res.error ?? "Couldn't update that one");
    }
  } catch (error) {
    log.error('Failed to moderate review:', error);
    toast.error("Couldn't update that. Try again?");
  }
}

function injectStyles(): void {
  if (document.getElementById('marketplace-admin-styles')) return;

  const style = document.createElement('style');
  style.id = 'marketplace-admin-styles';
  style.textContent =
    getMarketplaceAdminShellStyles(MARKETPLACE_ADMIN_CSS_TOKENS) +
    getMarketplaceAdminContentStyles(MARKETPLACE_ADMIN_CSS_TOKENS);
  document.head.appendChild(style);
}

export const marketplaceAdminUI = {
  open: openAdminQueue,
  close: closeAdminQueue,
};
