/**
 * Support Ferni - Founders Fund Experience
 *
 * Thin facade orchestrating modal lifecycle, focus management, and DOM events
 * while delegating markup, payment actions, and verbatim styles to
 * ./support-ferni/.
 *
 * @module support-ferni.ui
 */

import { DURATION } from '../config/animation-constants.js';
import { openSubscriptionManagement } from '../services/apple-iap.service.js';
import { isPaywallOn } from '../services/paywall.service.js';
import { openBillingPortal } from '../utils/billing.js';
import { createLogger } from '../utils/logger.js';
import { createTimeoutTracker } from '../utils/tracked-timeout.js';
import { openFoundersJourney } from './founders-journey.ui.js';
import { getStatus, loadStatus, type SubscriptionStatus } from './subscription.ui.js';
import {
  handleSupportPlantSeed,
  handleSupportUpgrade,
  selectSupportTipAmount,
  updateSupportLoadingState,
} from './support-ferni/actions.js';
import { buildSupportOverlayHtml } from './support-ferni/render-sections.js';
import { getSupportBaseStyles } from './support-ferni/styles-base.js';
import { getSupportFooterStyles } from './support-ferni/styles-footer.js';
import { getSupportTiersStyles } from './support-ferni/styles-tiers.js';
import { getSupportTipStyles } from './support-ferni/styles-tip.js';
import type { SupportCssTokens } from './support-ferni/types.js';

const log = createLogger('SupportFerniUI');
const { trackedTimeout } = createTimeoutTracker();

const SUPPORT_GREEN_20 = 'rgba(74, 103, 65, 0.2)';

const SUPPORT_CSS_TOKENS: SupportCssTokens = {
  backdrop: 'rgba(44, 37, 32, 0.75)',
  cardBg: 'var(--color-bg-elevated, #FFFDFB)',
  cardBorder: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  cardShadow: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  closeBg: 'var(--color-background-secondary, #f5f3f0)',
  closeColor: 'var(--color-text-secondary, #5a5048)',
  focusRingShadow: '0 0 0 3px var(--persona-tint)',
  tierHoverShadow: '0 4px 16px rgba(74, 103, 65, 0.1)',
  highlightBgEnd: 'rgba(74, 103, 65, 0.03)',
  highlightBorder: 'rgba(74, 103, 65, 0.15)',
  highlightHoverEnd: 'rgba(74, 103, 65, 0.08)',
  costTotalEnd: 'rgba(74, 103, 65, 0.05)',
  plantHoverShadow: '0 6px 20px rgba(74, 103, 65, 0.25)',
  plantActiveShadow: `0 2px 8px ${SUPPORT_GREEN_20}`,
  journeyBgStart: 'rgba(74, 103, 65, 0.06)',
  journeyBorder: SUPPORT_GREEN_20,
  journeyHoverShadow: '0 4px 16px rgba(74, 103, 65, 0.12)',
  durCardEnter: '500ms',
  durBreathe: '4s',
  durTierReveal: '400ms',
  durCostReveal: '350ms',
  durSpin: '1s',
  durZero: '0ms',
  fs075: '0.75rem',
  fs08125: '0.8125rem',
  fs0875: '0.875rem',
  fs09: '0.9rem',
  fs09375: '0.9375rem',
  fs1: '1rem',
  fs1125: '1.125rem',
  fs125: '1.25rem',
  fs15: '1.5rem',
  fs175: '1.75rem',
  imp: '!important',
  tierFeaturesClass: 'support-ferni-tier-features',
};

let overlay: HTMLElement | null = null;
let styleElement: HTMLStyleElement | null = null;
let selectedTipAmount = 0;
let previouslyFocusedElement: HTMLElement | null = null;

function saveFocus(): void {
  previouslyFocusedElement = document.activeElement as HTMLElement;
}

function restoreFocus(): void {
  previouslyFocusedElement?.focus();
  previouslyFocusedElement = null;
}

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export async function openSupportFerni(): Promise<void> {
  await loadStatus();
  if (!isPaywallOn()) {
    log.info('Support Ferni not opened: Ferni is free (no paywall)');
    return;
  }
  const status = getStatus();
  log.info('Opening Support Ferni modal', { tier: status?.tier });
  saveFocus();
  injectStyles();
  cleanupOrphanedElements();

  log.info('Creating overlay...');
  overlay = createOverlay(status);
  log.info('Overlay created', { hasOverlay: !!overlay });

  document.body.appendChild(overlay);
  log.info('Overlay appended to body');

  requestAnimationFrame(() => {
    log.info('requestAnimationFrame callback executing');
    overlay?.classList.add('support-ferni-overlay--open');
    log.info('Open class added to overlay');

    const closeBtn = overlay?.querySelector('.support-ferni-close') as HTMLElement;
    closeBtn?.focus();
    log.info('Support Ferni modal fully opened');
  });
}

function closeSupportFerni(): void {
  if (!overlay) return;

  overlay.classList.remove('support-ferni-overlay--open');

  trackedTimeout(
    () => {
      overlay?.remove();
      overlay = null;
      restoreFocus();
    },
    prefersReducedMotion() ? 0 : DURATION.SLOW
  );
}

export { closeSupportFerni };

function setLoading(loading: boolean): void {
  updateSupportLoadingState(overlay, loading, selectedTipAmount);
}

function createOverlay(status: SubscriptionStatus | null): HTMLElement {
  const container = document.createElement('div');
  container.className = 'support-ferni-overlay';
  container.setAttribute('role', 'dialog');
  container.setAttribute('aria-modal', 'true');
  container.setAttribute('aria-labelledby', 'support-ferni-title');
  container.innerHTML = buildSupportOverlayHtml(status);

  container.querySelector('.support-ferni-backdrop')?.addEventListener('click', closeSupportFerni);
  container.querySelector('.support-ferni-close')?.addEventListener('click', closeSupportFerni);

  container.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSupportFerni();
  });

  container.querySelectorAll('[data-upgrade-tier]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tier = (btn as HTMLElement).dataset.upgradeTier;
      if (tier) void handleSupportUpgrade(tier, setLoading);
    });
  });

  container.querySelectorAll('[data-tip-amount]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const amount = parseInt((btn as HTMLElement).dataset.tipAmount ?? '0', 10);
      selectedTipAmount = selectSupportTipAmount(container, amount);
    });
  });

  const customInput = container.querySelector('.support-ferni-tip-custom') as HTMLInputElement;
  customInput?.addEventListener('input', () => {
    const amount = parseInt(customInput.value, 10) || 0;
    selectedTipAmount = selectSupportTipAmount(container, amount, true);
  });

  container
    .querySelector('[data-action="plant-seed"]')
    ?.addEventListener('click', () => void handleSupportPlantSeed(selectedTipAmount, setLoading));

  container
    .querySelector('[data-action="billing"]')
    ?.addEventListener('click', () => void openBillingPortal({ openInNewTab: true }));
  container
    .querySelector('[data-action="apple-manage"]')
    ?.addEventListener('click', () => openSubscriptionManagement());

  container.querySelector('[data-action="see-vision"]')?.addEventListener('click', () => {
    closeSupportFerni();
    void openFoundersJourney();
  });

  return container;
}

function cleanupOrphanedElements(): void {
  document.querySelectorAll('.support-ferni-overlay').forEach((el) => el.remove());
}

function injectStyles(): void {
  if (document.getElementById('support-ferni-styles')) return;

  styleElement = document.createElement('style');
  styleElement.id = 'support-ferni-styles';
  styleElement.textContent =
    getSupportBaseStyles(SUPPORT_CSS_TOKENS) +
    getSupportTiersStyles(SUPPORT_CSS_TOKENS) +
    getSupportTipStyles(SUPPORT_CSS_TOKENS) +
    getSupportFooterStyles(SUPPORT_CSS_TOKENS);
  document.head.appendChild(styleElement);
}

export function initSupportFerniUI(): void {
  document.addEventListener('ferni:open-support', () => {
    void openSupportFerni();
  });

  log.debug('Support Ferni UI initialized');
}

export const supportFerniUI = {
  open: openSupportFerni,
  close: closeSupportFerni,
  init: initSupportFerniUI,
};

export default supportFerniUI;
