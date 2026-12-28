/**
 * Your Journey - Unified Relationship Progress & Milestones
 *
 * Thin facade orchestrating the Journey modal lifecycle, connection events,
 * and trust insights loading while delegating view rendering, animations,
 * sharing, and styles to ./journey/.
 *
 * @module journey.ui
 */

import { t } from '../i18n/index.js';
import { shownStreak } from '../config/no-streaks.js';
import { trapFocus } from '../utils/accessibility.js';
import { createLogger } from '../utils/logger.js';
import {
  getCelebratedCount,
  getMilestones,
  getProgress,
  getTotalMilestonesCount,
} from './ferni-milestones.ui.js';
import { JOURNEY_ICONS } from './icons/journey-icons.js';
import { animateIn, animateOut } from './journey/animations.js';
import { renderConnectionBanner } from './journey/connection-banner.js';
import { renderJourneyMap } from './journey/milestones-view.js';
import { bindJourneyModalListeners, buildJourneyModalHtml } from './journey/modal-shell.js';
import { followRelationshipOverview } from './journey/relationship-overview.js';
import { shareJourney } from './journey/share.js';
import { injectJourneyStyles } from './journey/styles.js';
import {
  buildTrustInsightsEmptyHtml,
  buildTrustInsightsHtml,
  buildTrustInsightsLoadingHtml,
  setupInsightsToggle,
} from './journey/trust-insights.js';
import { fetchTrustInsights } from './journey/trust-loader.js';
import type { ConnectionState, JourneyCategoryMeta, TrustInsights } from './journey/types.js';
import { soundUI } from './sound.ui.js';

export type { ConnectionState };
export { renderConnectionBanner };

const log = createLogger('JourneyUI');

let journeyModal: HTMLElement | null = null;
let isOpen = false;
let focusTrapCleanup: (() => void) | null = null;
let previousActiveElement: HTMLElement | null = null;
let trustInsightsData: TrustInsights | null = null;
let isLoadingTrustData = false;
let stopFollowingFacts: (() => void) | null = null;

const ICONS = JOURNEY_ICONS;

const CATEGORY_META: Record<string, JourneyCategoryMeta> = {
  relationship: {
    icon: ICONS.heart,
    titleKey: 'journey.categoryRelationship',
    color: 'var(--persona-primary, #4a6741)',
  },
  team: {
    icon: ICONS.team,
    titleKey: 'journey.categoryTeam',
    color: 'var(--color-peter, #3a6b73)',
  },
  conversation: {
    icon: ICONS.conversation,
    titleKey: 'journey.categoryConversation',
    color: 'var(--color-alex, #5a6b8a)',
  },
  discovery: {
    icon: ICONS.discovery,
    titleKey: 'journey.categoryDiscovery',
    color: 'var(--color-maya, #a67a6a)',
  },
  sweet: {
    icon: ICONS.sweet,
    titleKey: 'journey.categorySweet',
    color: 'var(--color-nayan, #b8956a)',
  },
};

function cleanupOrphanedElements(): void {
  document.querySelectorAll('.journey-modal').forEach((el) => el.remove());
  document.querySelectorAll('.journey-modal-backdrop').forEach((el) => el.remove());
}

export function openJourney(): void {
  cleanupOrphanedElements();
  if (isOpen) return;

  previousActiveElement = document.activeElement as HTMLElement;
  soundUI.play('switch');
  createModal();
  isOpen = true;

  if (journeyModal) {
    focusTrapCleanup = trapFocus(journeyModal);
    stopFollowingFacts = followRelationshipOverview(journeyModal, renderJourneyMap);
  }

  log.info('Journey opened');
}

export function closeJourney(): void {
  if (!isOpen || !journeyModal) return;

  focusTrapCleanup?.();
  focusTrapCleanup = null;
  stopFollowingFacts?.();
  stopFollowingFacts = null;
  window.removeEventListener('ferni:connection-heart-state', handleConnectionStateChange as EventListener);
  window.removeEventListener('ferni:indicator-state', handleIndicatorStateChange as EventListener);

  soundUI.play('click');
  void animateOut(journeyModal).then(() => {
    journeyModal?.remove();
    journeyModal = null;
    isOpen = false;
    if (previousActiveElement && previousActiveElement.focus) {
      previousActiveElement.focus();
      previousActiveElement = null;
    }
  });

  log.info('Journey closed');
}

export function toggleJourney(): void {
  if (isOpen) closeJourney();
  else openJourney();
}

function createModal(): void {
  document.querySelector('.journey-modal')?.remove();

  const milestones = getMilestones();
  const progress = getProgress();
  const celebrated = getCelebratedCount();
  const total = getTotalMilestonesCount();

  let connectionState: ConnectionState = 'disconnected';
  if (document.body.classList.contains('connected')) connectionState = 'connected';
  else if (document.body.classList.contains('connecting')) connectionState = 'connecting';

  const grouped: Record<string, typeof milestones> = {};
  for (const m of milestones) {
    if (!grouped[m.category]) grouped[m.category] = [];
    grouped[m.category]?.push(m);
  }

  const streak = shownStreak(progress.currentStreak);
  const totalDays = progress.conversationDays.length;

  journeyModal = document.createElement('div');
  journeyModal.className = 'journey-modal';
  journeyModal.setAttribute('role', 'dialog');
  journeyModal.setAttribute('aria-label', t('journey.yourJourney', 'Your Journey with Ferni'));
  journeyModal.innerHTML = buildJourneyModalHtml({
    connectionState,
    grouped,
    categoryMeta: CATEGORY_META,
    celebrated,
    total,
  });

  injectJourneyStyles();
  void loadTrustInsights();
  bindJourneyModalListeners(journeyModal, {
    onClose: closeJourney,
    onShare: () => { void shareJourney(celebrated, total, streak, totalDays); },
    onConnect: handleConnectClick,
    onConnectionStateChange: handleConnectionStateChange as EventListener,
    onIndicatorStateChange: handleIndicatorStateChange as EventListener,
  });

  document.body.appendChild(journeyModal);
  void animateIn(journeyModal);
}

function handleConnectClick(): void {
  log.info('Connect clicked from Journey modal');
  window.dispatchEvent(new CustomEvent('ferni:request-connect'));
  updateConnectionBanner('connecting');
}

function handleConnectionStateChange(e: CustomEvent<{ state: ConnectionState }>): void {
  const state = e.detail?.state;
  if (state && journeyModal) updateConnectionBanner(state);
}

function handleIndicatorStateChange(e: CustomEvent<{ priority: string }>): void {
  log.debug('Indicator state changed:', e.detail?.priority);
}

function updateConnectionBanner(state: ConnectionState): void {
  if (!journeyModal) return;
  const existingBanner = journeyModal.querySelector('.journey-connection');
  if (!existingBanner) return;
  const temp = document.createElement('div');
  temp.innerHTML = renderConnectionBanner(state);
  const newBanner = temp.firstElementChild;
  if (newBanner) {
    existingBanner.replaceWith(newBanner);
    journeyModal.querySelector('.journey-connect-btn')?.addEventListener('click', handleConnectClick);
  }
}

async function loadTrustInsights(): Promise<void> {
  if (isLoadingTrustData) return;
  isLoadingTrustData = true;
  const result = await fetchTrustInsights();
  if (result.status === 'data') {
    trustInsightsData = result.data;
    renderTrustInsights();
  } else if (result.status === 'error') {
    renderTrustInsightsError();
  } else {
    renderTrustInsightsEmpty();
  }
  isLoadingTrustData = false;
}

function renderTrustInsights(): void {
  if (!journeyModal || !trustInsightsData) return;
  const insightsBody = journeyModal.querySelector('.journey-insights-body');
  if (!insightsBody) return;

  const { growthMoments, winsCelebrated, sharedMoments, growthPatterns } = trustInsightsData;
  const hasData = growthMoments > 0 || winsCelebrated > 0 || sharedMoments > 0 || growthPatterns.length > 0;
  if (!hasData) {
    renderTrustInsightsEmpty();
    return;
  }

  insightsBody.innerHTML = buildTrustInsightsHtml(trustInsightsData);
  setupInsightsToggle(journeyModal);
}

function renderTrustInsightsError(): void {
  if (!journeyModal) return;
  const insightsBody = journeyModal.querySelector('.journey-insights-body');
  if (!insightsBody) return;

  insightsBody.setAttribute('data-state', 'error');
  insightsBody.innerHTML = `
    <div class="journey-insights-error" role="alert">
      <p class="journey-insights-empty__text">${t('journey.insightsLoadError')}</p>
      <button type="button" class="journey-connect-btn journey-insights-retry-btn">${t('common.retry')}</button>
    </div>
  `;

  insightsBody.querySelector('.journey-insights-retry-btn')?.addEventListener('click', () => {
    insightsBody.setAttribute('data-state', 'loading');
    insightsBody.innerHTML = buildTrustInsightsLoadingHtml();
    void loadTrustInsights();
  });

  setupInsightsToggle(journeyModal);
}

function renderTrustInsightsEmpty(): void {
  if (!journeyModal) return;
  const insightsBody = journeyModal.querySelector('.journey-insights-body');
  if (!insightsBody) return;

  insightsBody.innerHTML = buildTrustInsightsEmptyHtml();
  setupInsightsToggle(journeyModal);
}

if (typeof window !== 'undefined') {
  window.addEventListener('ferni:open-journey', () => { openJourney(); });
  (window as unknown as { journeyUI: typeof journeyUI }).journeyUI = {
    open: openJourney,
    close: closeJourney,
    toggle: toggleJourney,
    isOpen: () => isOpen,
  };
}

export const journeyUI = {
  open: openJourney,
  close: closeJourney,
  toggle: toggleJourney,
  isOpen: () => isOpen,
};

export default journeyUI;
