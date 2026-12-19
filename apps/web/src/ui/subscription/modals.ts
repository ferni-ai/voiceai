/**
 * Subscription Modals & Usage Indicator DOM Builders
 *
 * @module subscription/modals
 */

import { DURATION, STAGGER } from '../../config/animation-constants.js';
import { t } from '../../i18n/index.js';
import { addTapListener, addTapListeners } from '../../utils/ios-touch.js';
import {
  getAnimationDuration,
  ICONS,
  prefersReducedMotion,
  TIER_FEATURES_CLASS,
  trackedTimeout,
} from './a11y.js';
import { getDefaultTiers } from './api.js';
import type { SubscriptionConfig, SubscriptionStatus, SubscriptionTier } from './types.js';

interface UpgradeModalDeps {
  config: SubscriptionConfig | null;
  status: SubscriptionStatus | null;
  isLoading: boolean;
  onClose: () => void;
  onSelectTier: (tier: string) => void;
}

interface LimitModalDeps {
  onClose: () => void;
  onUpgrade: () => void;
}

export function createUpgradeModal(prompt: string | undefined, deps: UpgradeModalDeps): HTMLElement {
  const container = document.createElement('div');
  container.className = 'subscription-modal';
  container.setAttribute('role', 'dialog');
  container.setAttribute('aria-modal', 'true');
  container.setAttribute('aria-labelledby', 'subscription-title');
  container.setAttribute('aria-describedby', 'subscription-subtitle');

  const tiers = deps.config?.tiers || getDefaultTiers();

  container.innerHTML = `
    <div class="subscription-backdrop" aria-hidden="true"></div>
    <div class="subscription-card">
      <button class="subscription-close" aria-label="${t('accessibility.closeSubscription')}">
        ${ICONS.close}
      </button>
      
      <div class="subscription-header">
        <span class="subscription-eyebrow" aria-hidden="true">${t('subscription.foundersFund')}</span>
        <h2 id="subscription-title" class="subscription-title">
          ${prompt ? 'Help Us Build This' : 'Support Ferni'}
        </h2>
        <p id="subscription-subtitle" class="subscription-subtitle">
          ${prompt || "Ferni is free forever. If you believe in what we're building, chip in. As a thank you, we'll unlock some perks."}
        </p>
      </div>
      
      <div class="subscription-tiers" role="radiogroup" aria-label="${t('accessibility.subscriptionPlans')}">
        ${tiers.map((tier, index) => createTierCard(tier, index, deps.status, deps.isLoading)).join('')}
      </div>
      
      <p class="subscription-footer" aria-live="polite">
        ${t('subscription.notReady')}
      </p>
    </div>
  `;

  // Event listeners (iOS-compatible)
  addTapListener(container.querySelector('.subscription-backdrop'), deps.onClose);
  addTapListener(container.querySelector('.subscription-close'), deps.onClose);

  // Tier buttons with proper event handling
  addTapListeners(container, '.tier-button', (_e, btn) => {
    const tier = btn.dataset.tier;
    if (tier && tier !== 'free') {
      deps.onSelectTier(tier);
    }
  });

  // Keyboard support for tier buttons
  container.querySelectorAll('.tier-button').forEach((btn) => {
    btn.addEventListener('keydown', (e: Event) => {
      const keyEvent = e as KeyboardEvent;
      if (keyEvent.key === 'Enter' || keyEvent.key === ' ') {
        e.preventDefault();
        const tier = (e.currentTarget as HTMLElement).dataset.tier;
        if (tier && tier !== 'free') {
          deps.onSelectTier(tier);
        }
      }
    });
  });

  return container;
}

export function createLimitModal(
  _prompt: string,
  resetDate: string | undefined,
  deps: LimitModalDeps
): HTMLElement {
  const container = document.createElement('div');
  container.className = 'subscription-modal';
  container.setAttribute('role', 'alertdialog');
  container.setAttribute('aria-modal', 'true');
  container.setAttribute('aria-labelledby', 'limit-title');
  container.setAttribute('aria-describedby', 'limit-description');

  const formattedDate = resetDate
    ? new Date(resetDate).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
    : '';

  container.innerHTML = `
    <div class="subscription-backdrop" aria-hidden="true"></div>
    <div class="subscription-card subscription-card--limit">
      <button class="subscription-close" aria-label="${t('common.close')}">
        ${ICONS.close}
      </button>
      
      <div class="subscription-header">
        <div class="limit-icon" aria-hidden="true">${ICONS.heart}</div>
        <span class="subscription-eyebrow" aria-hidden="true">${t('subscription.pauseHere')}</span>
        <h2 id="limit-title" class="subscription-title">${t('subscription.seeYouSoon')}</h2>
        <p id="limit-description" class="subscription-subtitle">
          ${t('subscription.pauseMessage')}<br/>
          Want to talk longer? Founding Members get unlimited time — and they help keep Ferni free for everyone.
        </p>
        ${resetDate ? `<p class="reset-date">${t('subscription.sessionsResetOn')} <strong>${formattedDate}</strong></p>` : ''}
      </div>
      
      <div class="limit-actions" role="group" aria-label="${t('accessibility.options')}">
        <button aria-label="${t('subscription.becomeFoundingMember')}" class="limit-button limit-button--primary" data-action="upgrade">
          ${ICONS.heart}
          <span>${t('subscription.becomeFoundingMember')}</span>
        </button>
        <button class="limit-button limit-button--secondary" data-action="close">
          See you next time
        </button>
      </div>
      
      <p class="subscription-footer">
        ${t('subscription.memoriesSafe')}
      </p>
    </div>
  `;

  // Event listeners (iOS-compatible)
  addTapListener(container.querySelector('.subscription-backdrop'), deps.onClose);
  addTapListener(container.querySelector('.subscription-close'), deps.onClose);
  addTapListener(container.querySelector('[data-action="upgrade"]'), () => {
    deps.onClose();
    deps.onUpgrade();
  });
  addTapListener(container.querySelector('[data-action="close"]'), deps.onClose);

  return container;
}

function createTierCard(
  tier: SubscriptionTier,
  index: number,
  status: SubscriptionStatus | null,
  isLoading: boolean
): string {
  const isCurrentTier = status?.tier === tier.id;
  const isPopular = tier.popular;
  const isFree = tier.id === 'free';

  // Get formatted price - prefer API 'price' field, fall back to calculating from cents
  const getFormattedPrice = (): string => {
    if (isFree) return 'Free';
    // API returns pre-formatted price with currency symbol
    if (tier.price) return tier.price;
    // Legacy: calculate from priceInSmallestUnit or priceInCents (USD assumed)
    const priceInSmallest = tier.priceInSmallestUnit ?? tier.priceInCents ?? 0;
    return `$${(priceInSmallest / 100).toFixed(2)}`;
  };

  const priceAmount = getFormattedPrice();
  const priceText = isFree ? 'Free' : `${priceAmount} per month`;

  return `
    <article
      class="tier-card ${isPopular ? 'tier-card--popular' : ''} ${isCurrentTier ? 'tier-card--current' : ''}"
      style="animation-delay: ${prefersReducedMotion() ? 0 : index * STAGGER.NORMAL}ms"
      aria-labelledby="tier-${tier.id}-name"
      aria-describedby="tier-${tier.id}-desc"
    >
      ${isPopular ? `<div class="tier-badge" role="status">${ICONS.star} <span>${t('subscription.mostPopular')}</span></div>` : ''}
      ${isCurrentTier ? `<div class="tier-badge tier-badge--current" role="status">${t('subscription.currentPlan')}</div>` : ''}

      <h3 id="tier-${tier.id}-name" class="tier-name">${tier.name}</h3>
      <p id="tier-${tier.id}-desc" class="tier-description">${tier.description}</p>

      <div class="tier-price" aria-label="${priceText}">
        <span class="tier-amount">${priceAmount}</span>
        ${!isFree ? '<span class="tier-period">/month</span>' : ''}
      </div>
      
      <ul class="${TIER_FEATURES_CLASS}" aria-label="${t('accessibility.featuresIncluded')}">
        ${tier.features.map((f) => `<li>${ICONS.check} <span>${f}</span></li>`).join('')}
      </ul>
      
      <button
        class="tier-button ${isCurrentTier ? 'tier-button--current' : ''}"
        data-tier="${tier.id}"
        ${isCurrentTier || isFree ? 'disabled aria-disabled="true"' : ''}
        aria-label="${isCurrentTier ? 'You are a Founder - thank you!' : isFree ? 'You are part of the community' : `Chip in ${priceText} as a ${tier.name}`}"
      >
        ${isLoading ? ICONS.loader : ''}
        <span>${isCurrentTier ? t('subscription.currentPlan') : isFree ? t('subscription.freeForever') : t('subscription.chooseThis')}</span>
      </button>
    </article>
  `;
}

export function renderUsageIndicator(
  status: SubscriptionStatus,
  onOpenUpgrade: () => void
): void {
  const existing = document.querySelector('.usage-indicator');
  if (existing) existing.remove();

  // Get remaining from nested usage structure
  const remaining = status.usage?.conversationsRemaining ?? status.conversationsRemaining ?? 5;
  const total = 5; // Free tier is 5 conversations
  const percentage = (remaining / total) * 100;

  const indicator = document.createElement('button');
  indicator.className = 'usage-indicator';
  indicator.setAttribute('role', 'status');
  indicator.setAttribute('aria-live', 'polite');
  indicator.setAttribute(
    'aria-label',
    `${remaining} conversation${remaining !== 1 ? 's' : ''} remaining this month. Click to view subscription options.`
  );

  indicator.innerHTML = `
    <div class="usage-indicator__content">
      <span class="usage-indicator__text" aria-hidden="true">${remaining} conversation${remaining !== 1 ? 's' : ''} left</span>
      <div class="usage-indicator__bar" aria-hidden="true">
        <div class="usage-indicator__fill" style="width: ${percentage}%"></div>
      </div>
    </div>
  `;

  indicator.addEventListener('click', onOpenUpgrade);
  indicator.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpenUpgrade();
    }
  });

  document.body.appendChild(indicator);

  // Auto-hide after 5 seconds
  trackedTimeout(() => {
    indicator.classList.add('usage-indicator--hidden');
    trackedTimeout(() => indicator.remove(), getAnimationDuration(DURATION.SLOW));
  }, 5000);
}
