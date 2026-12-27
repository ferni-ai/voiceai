/**
 * Subscription Checkout & Upgrade Flow
 *
 * @module subscription/checkout
 */

import { t } from '../../i18n/index.js';
import { isPaywallOn } from '../../services/paywall.service.js';
import { appState } from '../../state/app.state.js';
import { apiPost } from '../../utils/api.js';
import { getApiHeadersAsync } from '../../utils/api-helpers.js';
import { billingErrorMessage } from '../../utils/billing.js';
import { createLogger } from '../../utils/logger.js';
import { toast } from '../whisper.ui.js';
import { announceToScreenReader, ICONS } from './a11y.js';

const log = createLogger('SubscriptionUI');

interface CheckoutHandlers {
  getModal: () => HTMLElement | null;
  setLoading: (loading: boolean) => void;
  onUpgradeComplete: (tier: string) => void;
}

export async function executeUpgradeCheckout(
  tier: string,
  handlers: CheckoutHandlers
): Promise<void> {
  if (!isPaywallOn()) return; // never start a checkout without a paywall
  const deviceId = appState.getState().deviceId;
  if (!deviceId) {
    log.error('No device ID for upgrade');
    return;
  }

  // Set loading state
  handlers.setLoading(true);
  updateButtonLoadingState(handlers.getModal(), tier, true);
  announceToScreenReader('Processing your upgrade...');

  log.info('Initiating upgrade to:', tier);

  // Store tier being upgraded to for success celebration
  sessionStorage.setItem('ferni_upgrade_tier', tier);

  try {
    const response = await apiPost<{ url?: string; error?: string }>('/subscription/checkout', {
      tier,
      successUrl: window.location.origin + '?upgrade=success&tier=' + tier,
      cancelUrl: window.location.origin + '?upgrade=cancel',
    });

    const result = response.ok && response.data ? response.data : {};

    if (response.ok && result.url) {
      // Redirect to Stripe checkout
      window.location.href = result.url;
    } else if (import.meta.env.DEV && response.status === 503) {
      await handleDevUpgrade(tier, deviceId); // Stripe not configured locally: simulate
    } else {
      showUpgradeError(response.status);
    }
  } catch (error) {
    log.error('Upgrade failed:', error);
    showUpgradeError();
  } finally {
    handlers.setLoading(false);
    updateButtonLoadingState(handlers.getModal(), tier, false);
  }

  handlers.onUpgradeComplete(tier);
}

function updateButtonLoadingState(
  modal: HTMLElement | null,
  tier: string,
  loading: boolean
): void {
  const button = modal?.querySelector(`[data-tier="${tier}"]`) as HTMLElement;
  if (button) {
    button.classList.toggle('tier-button--loading', loading);
    if (loading) {
      button.setAttribute('aria-busy', 'true');
      button.innerHTML = `${ICONS.loader} <span>${t('subscription.processing')}</span>`;
    } else {
      button.removeAttribute('aria-busy');
      button.innerHTML = `<span>${t('subscription.chooseThis')}</span>`;
    }
  }
}

function showUpgradeError(status?: number): void {
  toast.error(billingErrorMessage(status));
  announceToScreenReader("Couldn't process that upgrade. Try again?");
}

/**
 * Handle upgrade in dev mode when Stripe is not configured
 */
async function handleDevUpgrade(tier: string, deviceId: string): Promise<void> {
  // SECURITY: Only allow dev upgrade in development environment
  if (!import.meta.env.DEV) {
    log.warn('Dev upgrade not available in production');
    toast.error(t('toasts.thisFeatureIsOnlyAvailableInDevelopment'));
    return;
  }

  try {
    // Get authenticated headers (includes X-User-Id and Firebase token)
    const headers = await getApiHeadersAsync();

    const response = await fetch('/subscription/upgrade', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        device_id: deviceId,
        tier,
        // SECURITY: Only works in development - backend also validates NODE_ENV
        admin_key: 'dev-mode',
      }),
    });

    if (response.ok) {
      // Reload to show success
      window.location.href = window.location.origin + '?upgrade=success&tier=' + tier;
    } else {
      toast.info(t('toasts.stripeDevMode'));
    }
  } catch (error) {
    log.error('Dev upgrade failed:', error);
  }
}
