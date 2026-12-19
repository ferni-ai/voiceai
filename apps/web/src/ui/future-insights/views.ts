/**
 * HTML view builders for Future Insights UI.
 *
 * @module ui/future-insights/views
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { relationshipStageService } from '../../services/relationship-stage.service.js';
import { ICONS } from './horizons.js';
import type { InsightTeaser, TimeHorizon } from './types.js';

export function buildFutureInsightsModalHtml(
  horizons: TimeHorizon[],
  daysSinceFirstMeeting: number,
  activeHorizon: number
): string {
  const currentHorizon = horizons[activeHorizon];
  return `
    <div class="future-insights-backdrop"></div>
    <div class="future-insights-content">
      <header class="future-insights-header">
        <div class="future-insights-header__text">
          <span class="future-insights-eyebrow">${t('futureInsights.eyebrow')}</span>
          <h2 class="future-insights-title">${t('futureInsights.title')}</h2>
        </div>
        <button class="future-insights-close" aria-label="${t('accessibility.close')}">
          ${ICONS.close}
        </button>
      </header>

      <div class="future-insights-intro">
        <p class="future-insights-intro__text">
          ${t('futureInsights.intro')}
        </p>
        <div class="future-insights-intro__current">
          <span class="future-insights-intro__days">${daysSinceFirstMeeting}</span>
          <span class="future-insights-intro__label">${tp('futureInsights.daysTogether', daysSinceFirstMeeting)}</span>
        </div>
      </div>

      <div class="future-insights-timeline">
        ${horizons.map((h, i) => renderTimelineNode(h, i, activeHorizon)).join('')}
        <div class="future-insights-timeline__line"></div>
      </div>

      <div class="future-insights-horizon-detail" id="horizon-detail">
        ${currentHorizon ? renderHorizonDetail(currentHorizon) : ''}
      </div>

      <div class="future-insights-nav">
        <button class="future-insights-nav__btn future-insights-nav__prev" aria-label="${t('accessibility.previous')}">
          ${ICONS.chevronLeft}
        </button>
        <div class="future-insights-nav__dots">
          ${horizons
            .map(
              (h, i) => `
            <button 
              class="future-insights-nav__dot ${i === activeHorizon ? 'active' : ''}" 
              aria-label="${t('futureInsights.goToHorizon', { label: t(h.labelKey) })}"
              data-index="${i}"
            ></button>
          `
            )
            .join('')}
        </div>
        <button class="future-insights-nav__btn future-insights-nav__next" aria-label="${t('accessibility.next')}">
          ${ICONS.chevronRight}
        </button>
      </div>

      <footer class="future-insights-footer">
        <p class="future-insights-footer__cta">
          ${t('futureInsights.footerCta', { action: `<strong>${t('futureInsights.footerStartTalking')}</strong>` })}
        </p>
      </footer>
    </div>
  `;
}

export function renderTimelineNode(
  horizon: TimeHorizon,
  index: number,
  activeHorizon: number
): string {
  const isActive = index === activeHorizon;
  const isUnlocked = horizon.unlocked;

  return `
    <button 
      class="future-insights-timeline__node ${isActive ? 'active' : ''} ${isUnlocked ? 'unlocked' : 'locked'}"
      data-index="${index}"
      aria-label="${t(horizon.labelKey)}"
    >
      <span class="future-insights-timeline__icon">
        ${isUnlocked ? ICONS.sparkles : ICONS.lock}
      </span>
      <span class="future-insights-timeline__label">${t(horizon.labelKey)}</span>
    </button>
  `;
}

export function renderHorizonDetail(horizon: TimeHorizon): string {
  return `
    <div class="future-insights-horizon">
      <div class="future-insights-horizon__header">
        <h3 class="future-insights-horizon__title">${t(horizon.labelKey)}</h3>
        <p class="future-insights-horizon__tagline">${t(horizon.taglineKey)}</p>
        ${
          horizon.unlocked
            ? `<span class="future-insights-horizon__badge future-insights-horizon__badge--unlocked">${t('futureInsights.reached')}</span>`
            : `<span class="future-insights-horizon__badge">${tp('futureInsights.daysAway', horizon.days - relationshipStageService.getMetrics().daysSinceFirstMeeting)}</span>`
        }
      </div>

      <div class="future-insights-insights">
        ${horizon.insights.map((insight, i) => renderInsightCard(insight, i, horizon.unlocked)).join('')}
      </div>
    </div>
  `;
}

function renderInsightCard(insight: InsightTeaser, index: number, unlocked: boolean): string {
  return `
    <div 
      class="future-insights-card ${unlocked ? 'future-insights-card--unlocked' : ''}" 
      style="animation-delay: ${index * 100}ms"
    >
      <div class="future-insights-card__icon">${insight.icon}</div>
      <div class="future-insights-card__content">
        <span class="future-insights-card__capability">${t(insight.capabilityKey)}</span>
        <p class="future-insights-card__preview">${t(insight.previewKey)}</p>
        <blockquote class="future-insights-card__example">
          ${t(insight.exampleKey)}
        </blockquote>
      </div>
    </div>
  `;
}
