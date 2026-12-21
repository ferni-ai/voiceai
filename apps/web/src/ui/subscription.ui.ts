/**
 * Subscription UI - Founders Fund Experience (WCAG AA modal with focus trap & reduced motion).
 *
 * Thin facade orchestrating modal lifecycle, paywall gating, and public exports while
 * delegating API calls, checkout, celebration, DOM builders, and verbatim styles to
 * ./subscription/.
 */

import { DURATION } from '../config/animation-constants.js';
import { modalCoordinator } from '../services/modal-coordinator.service.js';
import { isPaywallOn } from '../services/paywall.service.js';
import { cleanupTapListeners } from '../utils/ios-touch.js';
import {
  animateModalIn,
  announceToScreenReader,
  getAnimationDuration,
  restoreFocus,
  saveFocus,
  trackedTimeout,
  trapFocus,
} from './subscription/a11y.js';
import { fetchSubscriptionConfig, fetchSubscriptionStatus } from './subscription/api.js';
import { handleUpgradeRedirect } from './subscription/celebration.js';
import { executeUpgradeCheckout } from './subscription/checkout.js';
import {
  createLimitModal,
  createUpgradeModal,
  renderUsageIndicator,
} from './subscription/modals.js';
import { getSubscriptionBaseStyles } from './subscription/styles-base.js';
import { getSubscriptionThemeStyles } from './subscription/styles-themes.js';
import { getSubscriptionTierStyles } from './subscription/styles-tiers.js';
import type {
  SubscriptionConfig,
  SubscriptionCssTokens,
  SubscriptionStatus,
  SubscriptionTier,
} from './subscription/types.js';
import { isVenmoChipInEnabled, openSupport } from './support/open-support.js';

export type { SubscriptionConfig, SubscriptionStatus, SubscriptionTier };

const SUBSCRIPTION_CSS_TOKENS: SubscriptionCssTokens = {
  c1: 'rgba(44, 37, 32, 0.75)',
  c2: 'var(--color-bg-elevated, #FFFDFB)',
  c3: 'var(--color-border-subtle, rgba(44, 37, 32, 0.08))',
  c4: 'var(--color-background-secondary, #f5f3f0)',
  c5: 'var(--color-text-secondary, #5a5048)',
  c6: 'var(--color-background-tertiary, #ebe8e3)',
  c7: 'var(--color-text-primary, #2C2520)',
  c8: 'var(--persona-primary, #4a6741)',
  c9: 'var(--persona-tint, rgba(74, 103, 65, 0.1))',
  c10: 'var(--color-text-muted, #7a6f63)',
  c11: 'var(--color-background-secondary, #faf8f5)',
  c12: 'var(--color-border-hover, #d4d0c8)',
  c13: 'var(--persona-tint, rgba(74, 103, 65, 0.05))',
  c14: 'var(--color-border-subtle, #e8e4de)',
  c15: 'var(--persona-secondary, #3d5a35)',
  c16: 'var(--color-border, #d4d0c8)',
  c17: 'var(--persona-tint, rgba(74, 103, 65, 0.15))',
  c18: 'var(--color-background-elevated, #FFFDFB)',
  c19: 'var(--color-background-tertiary, #e8e4de)',
  c20: 'rgba(28, 24, 20, 0.85)',
  c21: 'var(--color-background-elevated, #3a3330)',
  c22: 'var(--color-background-secondary, #4a4540)',
  c23: 'var(--color-border-subtle, #5a5550)',
  c24: 'var(--color-text-primary, #faf6f0)',
  c25: 'var(--color-text-secondary, #e8e2da)',
  c26: 'var(--color-background-tertiary, #5a5550)',
  sh1: '0 8px 32px rgba(0, 0, 0, 0.12), 0 2px 8px rgba(0, 0, 0, 0.06)',
  sh2: '0 0 0 3px var(--persona-tint, rgba(74, 103, 65, 0.3))',
  sh3: '0 0 0 3px var(--persona-tint, rgba(74, 103, 65, 0.4))',
  sh4: '0 0 0 3px rgba(90, 80, 72, 0.2)',
  sh5: 'var(--shadow-lg, 0 10px 15px -3px rgba(0, 0, 0, 0.1))',
  sh6: 'var(--shadow-xl, 0 20px 25px -5px rgba(0, 0, 0, 0.1))',
  sh7: '0 0 0 4px currentColor',
  d0: '0ms',
  d1: '1s',
  d2: '2s',
  fs1: '0.75rem',
  fs2: '0.875rem',
  fs3: '1rem',
  fs4: '1.125rem',
  fs5: '1.25rem',
  fs6: '1.5rem',
  fs7: '2rem',
};

// ============================================================================
// STATE
// ============================================================================

let modal: HTMLElement | null = null;
let styleElement: HTMLStyleElement | null = null;
let config: SubscriptionConfig | null = null;
let status: SubscriptionStatus | null = null;
let onUpgradeCallback: ((tier: string) => void) | null = null;
let isLoading = false;

// ============================================================================
// INITIALIZATION & STYLES
// ============================================================================

export function initSubscriptionUI(): void {
  cleanupOrphanedElements();
  injectStyles();
  void loadConfig();

  // Check for upgrade success/cancel URL parameters
  handleUpgradeRedirect({
    onEscape: hideModal,
    loadStatus,
    getStatus,
  });
}

function cleanupOrphanedElements(): void {
  document.querySelectorAll('.subscription-modal').forEach((el) => el.remove());
  document.querySelectorAll('#subscription-styles').forEach((el) => el.remove());
  document.querySelectorAll('#celebration-styles').forEach((el) => el.remove());
}

function injectStyles(): void {
  if (document.getElementById('subscription-styles')) return;

  styleElement = document.createElement('style');
  styleElement.id = 'subscription-styles';
  styleElement.textContent = `${getSubscriptionBaseStyles(SUBSCRIPTION_CSS_TOKENS)}\n${getSubscriptionTierStyles(SUBSCRIPTION_CSS_TOKENS)}\n${getSubscriptionThemeStyles(SUBSCRIPTION_CSS_TOKENS)}`;
  document.head.appendChild(styleElement);
}

// ============================================================================
// API
// ============================================================================

async function loadConfig(): Promise<void> {
  const loaded = await fetchSubscriptionConfig();
  if (loaded) {
    config = loaded;
  }
}

export async function loadStatus(): Promise<SubscriptionStatus | null> {
  const loaded = await fetchSubscriptionStatus();
  if (loaded) {
    status = loaded;
    return status;
  }
  return null;
}

export function getStatus(): SubscriptionStatus | null {
  return status;
}

export function setOnUpgrade(callback: (tier: string) => void): void {
  onUpgradeCallback = callback;
}

// ============================================================================
// MODAL DISPLAY & USAGE INDICATOR
// ============================================================================

export function showUpgradeModal(prompt?: string): void {
  if (!isPaywallOn()) return; // paywall off: no upsell, and no Venmo redirect from upgrade/limit prompts
  if (isVenmoChipInEnabled()) return void openSupport(); // paywall on + Venmo: every upgrade entry point chips in (#1031)
  modalCoordinator.request('subscription-upgrade', 'medium', () => {
    showUpgradeModalInternal(prompt);
  });
}

function showUpgradeModalInternal(prompt?: string): void {
  saveFocus();

  if (modal) {
    modal.remove();
  }

  modal = createUpgradeModal(prompt, {
    config,
    status,
    isLoading,
    onClose: hideModal,
    onSelectTier: (tier) => {
      void executeUpgradeCheckout(tier, {
        getModal: () => modal,
        setLoading: (loading) => {
          isLoading = loading;
        },
        onUpgradeComplete: (upgradedTier) => {
          onUpgradeCallback?.(upgradedTier);
        },
      });
    },
  });
  document.body.appendChild(modal);
  trapFocus(modal, hideModal);

  // Animate in
  requestAnimationFrame(() => {
    modal?.classList.add('subscription-modal--visible');
    animateModalIn(modal);

    // Focus first focusable element (close button)
    const closeBtn = modal?.querySelector('.subscription-close') as HTMLElement;
    closeBtn?.focus();
  });
}

export function hideModal(): void {
  if (!modal) return;

  modal.classList.remove('subscription-modal--visible');

  // Release modal coordinator locks
  modalCoordinator.release('subscription-upgrade');
  modalCoordinator.release('subscription-limit');

  // Clean up iOS tap listeners before removing
  cleanupTapListeners(modal);

  trackedTimeout(() => {
    modal?.remove();
    modal = null;
    restoreFocus();
  }, getAnimationDuration(DURATION.SLOW));
}

export function showLimitReachedModal(upgradePrompt: string, resetDate?: string): void {
  if (!isPaywallOn()) return; // no limits without a paywall; critical: shows even mid-conversation
  modalCoordinator.requestCriticalModal('subscription-limit', () => {
    showLimitReachedModalInternal(upgradePrompt, resetDate);
  });
}

function showLimitReachedModalInternal(upgradePrompt: string, resetDate?: string): void {
  saveFocus();

  if (modal) {
    modal.remove();
  }

  modal = createLimitModal(upgradePrompt, resetDate, {
    onClose: hideModal,
    onUpgrade: showUpgradeModal,
  });
  document.body.appendChild(modal);
  trapFocus(modal, hideModal);

  requestAnimationFrame(() => {
    modal?.classList.add('subscription-modal--visible');
    animateModalIn(modal);

    // Focus the upgrade button (primary action)
    const upgradeBtn = modal?.querySelector('[data-action="upgrade"]') as HTMLElement;
    upgradeBtn?.focus();
  });

  // Announce to screen readers
  announceToScreenReader(upgradePrompt);
}

export function showUsageIndicator(): void {
  if (!status || status.tier !== 'free' || !isPaywallOn()) return;
  renderUsageIndicator(status, () => showUpgradeModal());
}

// ============================================================================
// EXPORTS
// ============================================================================

export const subscriptionUI = {
  init: initSubscriptionUI,
  showUpgrade: showUpgradeModal,
  showLimit: showLimitReachedModal,
  hide: hideModal,
  loadStatus,
  getStatus,
  setOnUpgrade,
  showUsageIndicator,
};
