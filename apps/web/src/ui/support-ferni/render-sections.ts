/**
 * Support Ferni Section Renderers
 *
 * Pure HTML builders for the Support Ferni overlay, cost transparency breakdown,
 * tier upgrade cards, supporter acknowledgement, tipping, and billing links.
 *
 * @module support-ferni/render-sections
 */

import { t } from '../../i18n/index.js';
import type { SubscriptionStatus } from '../subscription.ui.js';
import { COST_ITEMS, DEFAULT_TIER, formatUsd, SUPPORT_ICONS, TIERS, TIP_AMOUNTS } from './data.js';

export function buildSupportOverlayHtml(status: SubscriptionStatus | null): string {
  const currentTier = status?.tier ?? 'free';
  const tierInfo = TIERS.find((tier) => tier.id === currentTier) ?? DEFAULT_TIER;

  return `
    <div class="support-ferni-backdrop" aria-hidden="true"></div>
    <div class="support-ferni-card">
      <button class="support-ferni-close" aria-label="${t('common.close')}">${SUPPORT_ICONS.close}</button>
      
      <header class="support-ferni-header">
        <div class="support-ferni-icon">${SUPPORT_ICONS.heart}</div>
        <span class="support-ferni-eyebrow">${t('support.eyebrow')}</span>
        <h2 id="support-ferni-title" class="support-ferni-title">${t('support.title')}</h2>
        <p class="support-ferni-subtitle">${t('support.subtitle')}</p>
      </header>

      <div class="support-ferni-content">
        <!-- Vision Journey Link -->
        <button class="support-ferni-journey-btn" data-action="see-vision">
          ${SUPPORT_ICONS.compass}
          <span>${t('support.seeVision')}</span>
          ${SUPPORT_ICONS.arrowRight}
        </button>

        <!-- Cost Transparency Section -->
        ${renderCostTransparency()}

        <!-- Current Relationship Status -->
        <section class="support-ferni-section support-ferni-current">
          <div class="support-ferni-current-tier">
            <div class="support-ferni-tier-badge ${currentTier !== 'free' ? 'support-ferni-tier-badge--active' : ''}">
              ${currentTier === 'free' ? SUPPORT_ICONS.heart : SUPPORT_ICONS.sparkles}
              <span>${t(tierInfo.nameKey)}</span>
            </div>
            <p class="support-ferni-tier-tagline">${t(tierInfo.taglineKey)}</p>
          </div>
        </section>

        <!-- Ways to Grow Together -->
        ${currentTier === 'free' ? renderUpgradeOptions(currentTier) : ''}

        <!-- Manage Your Support -->
        ${currentTier !== 'free' ? renderManageSection() : ''}

        <!-- Plant a Seed (Tipping) -->
        ${renderPlantASeed()}

        <!-- Billing Link -->
        ${currentTier !== 'free' ? renderBillingLink(status?.billingSource) : ''}
      </div>

      <footer class="support-ferni-footer">
        <p>${t('support.footer')}</p>
      </footer>
    </div>
  `;
}

function renderCostTransparency(): string {
  const rows = COST_ITEMS.map(
    (item) =>
      `          <div class="support-ferni-cost-item${item.isTotal ? ' support-ferni-cost-total' : ''}" style="animation-delay: ${item.delayMs}ms">
            <span class="support-ferni-cost-label">${t(item.labelKey)}</span>
            <span class="support-ferni-cost-value">${item.value}</span>
          </div>`
  ).join('\n');

  return `
    <section class="support-ferni-section support-ferni-cost-transparency">
      <h3 class="support-ferni-section-title">
        ${SUPPORT_ICONS.infinity}
        <span>${t('support.costTransparency.title')}</span>
      </h3>
      <div class="support-ferni-cost-breakdown">
        <p class="support-ferni-cost-intro">
          ${t('support.costTransparency.intro')}
        </p>
        <div class="support-ferni-cost-items">
${rows}
        </div>
        <p class="support-ferni-cost-note">
          ${t('support.costTransparency.note')}
        </p>
      </div>
    </section>
  `;
}

function renderUpgradeOptions(currentTier: string): string {
  const upgradeTiers = TIERS.filter((tier) => tier.id !== 'free' && tier.id !== currentTier);

  return `
    <section class="support-ferni-section support-ferni-upgrade">
      <h3 class="support-ferni-section-title">${t('support.growTogether')}</h3>
      <div class="support-ferni-tiers">
        ${upgradeTiers
          .map(
            (tier, index) => `
          <button aria-label="${t('support.chooseTier', { name: t(tier.nameKey) })}" class="support-ferni-tier-card ${tier.id === 'friend' ? 'support-ferni-tier-card--highlighted' : ''}" data-upgrade-tier="${tier.id}" style="animation-delay: ${index * 100}ms">
            <div class="support-ferni-tier-header">
              <span class="support-ferni-tier-name">${t(tier.nameKey)}</span>
              <span class="support-ferni-tier-price">${t('support.perMonth', { price: formatUsd(tier.monthlyUsd ?? 0) })}</span>
            </div>
            <ul class="support-ferni-tier-features">
              ${tier.featureKeys.map((key) => `<li>${SUPPORT_ICONS.check} ${t(key)}</li>`).join('')}
            </ul>
          </button>
        `
          )
          .join('')}
      </div>
    </section>
  `;
}

function renderManageSection(): string {
  return `
    <section class="support-ferni-section support-ferni-manage">
      <div class="support-ferni-manage-status">
        <div class="support-ferni-manage-icon">${SUPPORT_ICONS.sparkles}</div>
        <div class="support-ferni-manage-text">
          <span class="support-ferni-manage-title">${t('support.thankYouSupporter')}</span>
          <span class="support-ferni-manage-subtitle">${t('support.yourSupport')}</span>
        </div>
      </div>
    </section>
  `;
}

function renderPlantASeed(): string {
  return `
    <section class="support-ferni-section support-ferni-tip">
      <h3 class="support-ferni-section-title">
        <span class="support-ferni-tip-icon">${SUPPORT_ICONS.seed}</span>
        ${t('support.plantASeed')}
      </h3>
      <p class="support-ferni-tip-desc">${t('support.plantDesc')}</p>
      
      <div class="support-ferni-tip-amounts">
        ${TIP_AMOUNTS.map(
          (tip) => `
          <button class="support-ferni-tip-btn" data-tip-amount="${tip.amount}">
            <span class="support-ferni-tip-label">${formatUsd(tip.amount)}</span>
            <span class="support-ferni-tip-impact">${t(tip.impactKey)}</span>
          </button>
        `
        ).join('')}
      </div>
      
      <div class="support-ferni-tip-custom-wrap">
        <span class="support-ferni-tip-custom-prefix">$</span>
        <input 
          type="number" 
          class="support-ferni-tip-custom" 
          placeholder="${t('placeholders.customAmount')}"
          min="1"
          max="999"
          aria-label="${t('placeholders.customAmount')}"
        />
      </div>
      
      <button class="support-ferni-plant-btn" data-action="plant-seed" disabled>
        ${SUPPORT_ICONS.seed}
        <span>${t('support.plantButton')}</span>
      </button>
    </section>
  `;
}

/** Only a Stripe plan gets Stripe's portal; an App Store plan is changed with Apple. */
function renderBillingLink(source: SubscriptionStatus['billingSource']): string {
  if (source !== 'stripe' && source !== 'app_store') return '';
  const apple = source === 'app_store';
  return `
    <section class="support-ferni-section support-ferni-billing">
      ${apple ? `<p class="support-ferni-tip-desc">${t('manageSubscription.apple.source')}</p>` : ''}
      <button class="support-ferni-billing-btn" data-action="${apple ? 'apple-manage' : 'billing'}">
        ${SUPPORT_ICONS.creditCard}
        <span>${apple ? t('manageSubscription.buttons.manageApple') : t('support.manageBilling')}</span>
        ${SUPPORT_ICONS.externalLink}
      </button>
    </section>
  `;
}
