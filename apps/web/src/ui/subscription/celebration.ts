/**
 * Subscription Upgrade Redirect Verification & Celebration Modal
 *
 * @module subscription/celebration
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { appState } from '../../state/app.state.js';
import { apiGet } from '../../utils/api.js';
import { addTapListener } from '../../utils/ios-touch.js';
import { createLogger } from '../../utils/logger.js';
import { toast } from '../whisper.ui.js';
import {
  announceToScreenReader,
  getAnimationDuration,
  ICONS,
  prefersReducedMotion,
  restoreFocus,
  saveFocus,
  trackedTimeout,
  trapFocus,
} from './a11y.js';
import type { SubscriptionStatus } from './types.js';

const log = createLogger('SubscriptionUI');

interface CelebrationDeps {
  onEscape: () => void;
  loadStatus: () => Promise<SubscriptionStatus | null>;
  getStatus: () => SubscriptionStatus | null;
}

/**
 * Handle redirect back from Stripe checkout
 * Shows celebration for success, quiet message for cancel
 *
 * IMPORTANT: We verify the payment actually went through before celebrating.
 * Stripe webhooks can take a few seconds to process.
 */
export function handleUpgradeRedirect(deps: CelebrationDeps): void {
  const params = new URLSearchParams(window.location.search);
  const upgradeStatus = params.get('upgrade');
  const tier = params.get('tier') || sessionStorage.getItem('ferni_upgrade_tier') || 'friend';
  const sessionId = params.get('session_id');

  sessionStorage.removeItem('ferni_upgrade_tier');

  if (!upgradeStatus) return;

  // Clean up URL (remove upgrade params)
  const cleanUrl = new URL(window.location.href);
  cleanUrl.searchParams.delete('upgrade');
  cleanUrl.searchParams.delete('tier');
  cleanUrl.searchParams.delete('session_id');
  window.history.replaceState({}, '', cleanUrl.toString());

  if (upgradeStatus === 'success') {
    // Verify payment actually completed before celebrating
    void verifyPaymentAndCelebrate(tier, sessionId, deps);
  } else if (upgradeStatus === 'cancel') {
    // Gentle, no-pressure message
    toast.info("No worries! I'm still here whenever you're ready.");
  }
}

/**
 * Verify payment completed and show celebration.
 * Polls for webhook processing if needed.
 */
async function verifyPaymentAndCelebrate(
  tier: string,
  sessionId: string | null,
  deps: CelebrationDeps
): Promise<void> {
  const deviceId = appState.getState().deviceId;

  toast.info(t('toasts.justAMoment'));

  // Try to verify payment (with polling for webhook processing)
  const maxAttempts = 10;
  const pollInterval = 1500; // 1.5 seconds

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const params = new URLSearchParams({
        userId: deviceId,
        ...(sessionId && { session_id: sessionId }),
      });

      const response = await apiGet<{ verified?: boolean; tier?: string }>(
        `/subscription/verify-session?${params}`
      );
      const result = response.ok && response.data ? response.data : { verified: false };

      if (result.verified) {
        // Payment confirmed! Show celebration
        log.info('Payment verified, showing celebration');
        showUpgradeSuccessCelebration(result.tier || tier, deps);
        return;
      }

      // Not verified yet - wait and retry (webhook might still be processing)
      if (attempt < maxAttempts - 1) {
        log.debug(`Payment not yet confirmed, attempt ${attempt + 1}/${maxAttempts}`);
        await new Promise<void>((resolve) => setTimeout(resolve, pollInterval));
      }
    } catch (error) {
      log.warn('Error verifying payment:', error);
      // Continue polling on error
      if (attempt < maxAttempts - 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, pollInterval));
      }
    }
  }

  // If we get here, verification timed out
  // Still show celebration (optimistic) but with different message
  log.warn('Payment verification timed out, showing optimistic celebration');
  showUpgradeSuccessCelebration(tier, deps);

  // Show a gentle note that it might take a moment
  trackedTimeout(() => {
    toast.info("You're all set! Changes may take a moment to show everywhere.");
  }, 2000);
}

/**
 * Show beautiful celebration for successful upgrade
 * Warm, human-centered messaging that celebrates the relationship
 */
function showUpgradeSuccessCelebration(tier: string, deps: CelebrationDeps): void {
  saveFocus();

  const tierNames: Record<string, string> = {
    friend: t('subscription.becomeFoundingMember'),
    partner: 'Founding Patron',
  };

  const tierName = tierNames[tier] || tier;

  const container = document.createElement('div');
  container.className = 'subscription-modal subscription-modal--celebration';
  container.setAttribute('role', 'dialog');
  container.setAttribute('aria-modal', 'true');
  container.setAttribute('aria-labelledby', 'celebration-title');
  container.setAttribute('aria-describedby', 'celebration-message');

  container.innerHTML = `
    <div class="subscription-backdrop" aria-hidden="true"></div>
    <div class="subscription-card celebration-card">
      <div class="celebration-content">
        <div class="celebration-icon" aria-hidden="true">
          ${ICONS.sparkles}
        </div>
        <span class="subscription-eyebrow" aria-hidden="true">${t('subscription.welcomeFounder')}</span>
        <h2 id="celebration-title" class="subscription-title">${t('subscription.youreOneOfUs')}</h2>
        <p id="celebration-message" class="celebration-message">
          You're not just supporting us — you're helping us build something we believe everyone deserves.<br/>
          We're in this together.
        </p>
        <div class="celebration-tier" aria-label="${t('accessibility.yourNewPlan')}">
          <span class="tier-badge">${tierName}</span>
        </div>
        <button aria-label="${t('subscription.letsTalk')}" class="celebration-button" data-action="start" autofocus>
          ${ICONS.heart}
          <span>${t('subscription.letsTalk')}</span>
        </button>
      </div>
    </div>
  `;

  document.body.appendChild(container);
  trapFocus(container, deps.onEscape);

  // Announce to screen readers
  announceToScreenReader(`You've upgraded to ${tierName}. Thank you for supporting Ferni.`);

  // Animate in (respecting reduced motion)
  requestAnimationFrame(() => {
    container.classList.add('subscription-modal--visible');

    if (!prefersReducedMotion()) {
      const card = container.querySelector('.celebration-card');
      if (card instanceof HTMLElement) {
        card.animate(
          [
            { transform: 'scale(0.8) translateY(30px)', opacity: '0' },
            { transform: 'scale(1.02) translateY(-5px)', opacity: '1' },
            { transform: 'scale(1) translateY(0)', opacity: '1' },
          ],
          {
            duration: DURATION.DRAMATIC,
            easing: EASING.SPRING,
            fill: 'forwards',
          }
        );
      }
    }

    // Focus the button
    const startBtn = container.querySelector('[data-action="start"]') as HTMLElement;
    startBtn?.focus();
  });

  // Event handlers (iOS-compatible)
  addTapListener(container.querySelector('.subscription-backdrop'), () =>
    closeCelebration(container, deps)
  );
  addTapListener(container.querySelector('[data-action="start"]'), () =>
    closeCelebration(container, deps)
  );

  // Reload subscription status
  void deps.loadStatus();
}

function closeCelebration(container: HTMLElement, deps: CelebrationDeps): void {
  container.classList.remove('subscription-modal--visible');
  trackedTimeout(() => {
    container.remove();
    restoreFocus();

    // Refresh subscription status and badge after celebration closes
    // This ensures the UI reflects the new tier
    void deps.loadStatus().then(() => {
      log.debug('Subscription status refreshed after celebration');
      // Dispatch custom event for other components to react
      window.dispatchEvent(
        new CustomEvent('subscription-upgraded', {
          detail: { tier: deps.getStatus()?.tier },
        })
      );
    });
  }, getAnimationDuration(DURATION.SLOW));
}
