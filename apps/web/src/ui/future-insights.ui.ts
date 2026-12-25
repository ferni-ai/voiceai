/**
 * Future Insights - "What I'll Know About You"
 *
 * Thin facade orchestrating the forward-looking relationship depth modal and
 * delegating horizon data, view builders, animations, and verbatim styles to
 * ./future-insights/.
 *
 * @module future-insights.ui
 */

import { DURATION } from '../config/animation-constants.js';
import { t } from '../i18n/index.js';
import { relationshipStageService } from '../services/relationship-stage.service.js';
import { trapFocus } from '../utils/accessibility.js';
import { createLogger } from '../utils/logger.js';
import { animateIn, animateOut } from './future-insights/animations.js';
import { getTimeHorizons } from './future-insights/horizons.js';
import { getFutureInsightsDetailStyles } from './future-insights/styles-detail.js';
import { getFutureInsightsShellStyles } from './future-insights/styles-shell.js';
import type { FutureInsightsCssTokens } from './future-insights/types.js';
import { buildFutureInsightsModalHtml, renderHorizonDetail } from './future-insights/views.js';
import { soundUI } from './sound.ui.js';

const log = createLogger('FutureInsightsUI');

const FUTURE_INSIGHTS_CSS_TOKENS: FutureInsightsCssTokens = {
  backdropBg: 'rgba(44, 37, 32, 0.75)',
  elevatedBg: 'var(--color-background-elevated, #FFFDFB)',
  textPrimary: 'var(--color-text-primary, #2C2520)',
  bgSubtle05: 'var(--color-background-subtle, rgba(0,0,0,0.05))',
  bgSubtle02: 'var(--color-background-subtle, rgba(0,0,0,0.02))',
  bgHover: 'var(--color-background-hover, rgba(0,0,0,0.1))',
  textSecondary: 'var(--color-text-secondary, #5a4a3a)',
  textMuted: 'var(--color-text-muted, #7a6a5a)',
  personaTint10: 'var(--persona-tint, rgba(74, 103, 65, 0.1))',
  personaTint05: 'var(--persona-tint, rgba(74, 103, 65, 0.05))',
  personaPrimary: 'var(--persona-primary, #4a6741)',
  personaPrimary20: 'var(--persona-primary, rgba(74, 103, 65, 0.2))',
  personaPrimary30: 'var(--persona-primary, rgba(74, 103, 65, 0.3))',
  border10: 'var(--color-border, rgba(0,0,0,0.1))',
  border05: 'var(--color-border, rgba(0,0,0,0.05))',
  border15: 'var(--color-border, rgba(0,0,0,0.15))',
  activeNodeShadow: '0 4px 12px rgba(74, 103, 65, 0.3)',
  durFast: 'var(--duration-fast, 100ms)',
  durNormal: 'var(--duration-normal, 200ms)',
  durSlow: 'var(--duration-slow, 300ms)',
  fs060: '0.6rem',
  fs065: '0.65rem',
  fs070: '0.7rem',
  fs080: '0.8rem',
  fs085: '0.85rem',
  fs090: '0.9rem',
  fs125: '1.25rem',
  fs150: '1.5rem',
  fs175: '1.75rem',
};

let modal: HTMLElement | null = null;
let isOpen = false;
let focusTrapCleanup: (() => void) | null = null;
let previousActiveElement: HTMLElement | null = null;
let activeHorizon = 0;

function cleanupOrphanedElements(): void {
  document.querySelectorAll('.future-insights-modal').forEach((el) => el.remove());
  document.querySelectorAll('.future-insights-backdrop').forEach((el) => el.remove());
}

export function openFutureInsights(): void {
  cleanupOrphanedElements();
  if (isOpen) return;

  previousActiveElement = document.activeElement as HTMLElement;
  soundUI.play('switch');
  createModal();
  isOpen = true;

  if (modal) {
    focusTrapCleanup = trapFocus(modal);
  }

  log.info('Future Insights opened');
}

export function closeFutureInsights(): void {
  if (!isOpen || !modal) return;

  if (focusTrapCleanup) {
    focusTrapCleanup();
    focusTrapCleanup = null;
  }

  soundUI.play('click');
  void animateOut(modal).then(() => {
    modal?.remove();
    modal = null;
    isOpen = false;
    activeHorizon = 0;

    if (previousActiveElement?.focus) {
      previousActiveElement.focus();
      previousActiveElement = null;
    }
  });

  log.info('Future Insights closed');
}

export function toggleFutureInsights(): void {
  if (isOpen) {
    closeFutureInsights();
  } else {
    openFutureInsights();
  }
}

function createModal(): void {
  document.querySelector('.future-insights-modal')?.remove();

  const horizons = getTimeHorizons();
  const metrics = relationshipStageService.getMetrics();

  modal = document.createElement('div');
  modal.className = 'future-insights-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-label', t('futureInsights.title'));
  modal.innerHTML = buildFutureInsightsModalHtml(
    horizons,
    metrics.daysSinceFirstMeeting,
    activeHorizon
  );

  injectStyles();
  setupEventListeners();

  document.body.appendChild(modal);
  animateIn(modal);
}

function setupEventListeners(): void {
  if (!modal) return;

  modal.querySelector('.future-insights-close')?.addEventListener('click', closeFutureInsights);
  modal.querySelector('.future-insights-backdrop')?.addEventListener('click', closeFutureInsights);

  modal.querySelectorAll('.future-insights-timeline__node').forEach((node) => {
    node.addEventListener('click', (e) => {
      const target = e.currentTarget as HTMLElement;
      const index = parseInt(target.dataset.index ?? '0', 10);
      navigateToHorizon(index);
    });
  });

  modal.querySelector('.future-insights-nav__prev')?.addEventListener('click', () => {
    navigateToHorizon(Math.max(0, activeHorizon - 1));
  });
  modal.querySelector('.future-insights-nav__next')?.addEventListener('click', () => {
    const horizons = getTimeHorizons();
    navigateToHorizon(Math.min(horizons.length - 1, activeHorizon + 1));
  });

  modal.querySelectorAll('.future-insights-nav__dot').forEach((dot) => {
    dot.addEventListener('click', (e) => {
      const target = e.currentTarget as HTMLElement;
      const index = parseInt(target.dataset.index ?? '0', 10);
      navigateToHorizon(index);
    });
  });

  const handleEscape = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      closeFutureInsights();
      document.removeEventListener('keydown', handleEscape);
    }
  };
  document.addEventListener('keydown', handleEscape);
}

function navigateToHorizon(index: number): void {
  if (!modal) return;

  const horizons = getTimeHorizons();
  if (index < 0 || index >= horizons.length) return;

  activeHorizon = index;
  soundUI.play('click');

  modal.querySelectorAll('.future-insights-timeline__node').forEach((node, i) => {
    node.classList.toggle('active', i === index);
  });

  modal.querySelectorAll('.future-insights-nav__dot').forEach((dot, i) => {
    dot.classList.toggle('active', i === index);
  });

  const detailContainer = modal.querySelector('#horizon-detail');
  if (detailContainer) {
    detailContainer.classList.add('transitioning');

    setTimeout(() => {
      const horizon = horizons[index];
      if (horizon) {
        detailContainer.innerHTML = renderHorizonDetail(horizon);
      }
      detailContainer.classList.remove('transitioning');
    }, DURATION.FAST);
  }
}

function injectStyles(): void {
  if (document.getElementById('future-insights-styles')) return;

  const style = document.createElement('style');
  style.id = 'future-insights-styles';
  style.textContent =
    getFutureInsightsShellStyles(FUTURE_INSIGHTS_CSS_TOKENS) +
    getFutureInsightsDetailStyles(FUTURE_INSIGHTS_CSS_TOKENS);
  document.head.appendChild(style);
}

export const futureInsightsUI = {
  open: openFutureInsights,
  close: closeFutureInsights,
  toggle: toggleFutureInsights,
  isOpen: () => isOpen,
};

export default futureInsightsUI;
