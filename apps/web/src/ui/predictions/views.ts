/**
 * Predictions UI View Renderers
 *
 * Pure HTML renderers for empty state, load failure, stats header, prediction
 * groups, and individual prediction cards.
 *
 * @module predictions/views
 */

import { formatDate, formatNumber, t } from '../../i18n/index.js';
import { toneBand, type PredictionData } from '../../services/prediction-data.js';
import { escapeHtml, ICONS } from '../engagement-components.js';
import { metricLabel } from '../prediction-resolution-copy.js';
import type { PredictionsUIData } from './types.js';

const CATEGORY_ICONS: Record<string, string> = {
  mood: ICONS.sunny,
  productivity: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
    <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/>
    <polyline points="22 4 12 14.01 9 11.01"/>
  </svg>`,
  health: ICONS.heart,
  social: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/>
    <circle cx="9" cy="7" r="4"/>
    <path d="M23 21v-2a4 4 0 0 0-3-3.87"/>
    <path d="M16 3.13a4 4 0 0 1 0 7.75"/>
  </svg>`,
  finance: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
    <line x1="12" y1="1" x2="12" y2="23"/>
    <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>
  </svg>`,
  default: ICONS.clock,
};

/** No predictions yet: say what the feature is and how this panel fills. */
export function renderEmptyState(): string {
  return `
      <div class="predictions-empty">
        <!-- Hero Section -->
        <div class="predictions-empty__hero">
          <div class="predictions-empty__icon">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"/>
              <path d="M12 6v6l4 2"/>
            </svg>
          </div>
          <h3 class="predictions-empty__title">${t('predictions.title')}</h3>
          <p class="predictions-empty__subtitle">
            ${t('predictions.description')}
          </p>
        </div>

        <div class="predictions-empty__cta">
          <p class="predictions-empty__cta-text">${t('predictions.ctaText')}</p>
        </div>
      </div>
    `;
}

export function renderStatsHeader(data: PredictionsUIData): string {
  return `
      <div class="predictions-stats">
        <div class="predictions-stat">
          <span class="predictions-stat__value">${data.accuracy !== null ? formatNumber(data.accuracy / 100, { style: 'percent' }) : '--'}</span>
          <span class="predictions-stat__label">${t('predictions.accuracyLabel')}</span>
        </div>
        <div class="predictions-stat">
          <span class="predictions-stat__value">${data.totalResolved}</span>
          <span class="predictions-stat__label">${t('predictions.resolved')}</span>
        </div>
        <div class="predictions-stat">
          <span class="predictions-stat__value">${data.currentStreak}</span>
          <span class="predictions-stat__label">${t('predictions.streak')}</span>
        </div>
      </div>
    `;
}

export function renderPredictionGroup(
  title: string,
  predictions: PredictionData[],
  isPending: boolean
): string {
  const items = predictions.map((p) => renderPredictionCard(p, isPending)).join('');

  return `
      <section class="predictions-group">
        <h3 class="predictions-group__title">${escapeHtml(title)}</h3>
        <div class="predictions-group__items">${items}</div>
      </section>
    `;
}

function renderPredictionCard(prediction: PredictionData, isPending: boolean): string {
  const icon = CATEGORY_ICONS[prediction.category] || CATEGORY_ICONS['default'];
  const date = formatDate(new Date(prediction.createdAt), { month: 'short', day: 'numeric' });

  let statusClass = '';
  let resultHtml = '';

  const metrics = prediction.metrics ?? [];
  if (!isPending && prediction.actualOutcome !== undefined) {
    // Status comes from the server's score; unscored results get no verdict.
    const band = typeof prediction.accuracy === 'number' ? toneBand(prediction.accuracy) : null;
    statusClass = band
      ? `prediction-card--${band === 'spotOn' ? 'accurate' : band === 'close' ? 'close' : 'off'}`
      : '';
    const score =
      typeof prediction.accuracy === 'number'
        ? ` · ${escapeHtml(t('predictionResolution.scored', { accuracy: prediction.accuracy }))}`
        : '';
    resultHtml = `
        <div class="prediction-card__result">
          <span class="prediction-card__predicted">${escapeHtml(t('predictionResolution.youGuessed', { value: prediction.userPrediction }))}</span>
          <span class="prediction-card__actual">${escapeHtml(t('predictionResolution.actual', { value: prediction.actualOutcome }))}${score}</span>
        </div>
      `;
  } else if (isPending) {
    const guesses =
      metrics.length > 0
        ? metrics.map((m) => `${metricLabel(m.key)}: ${m.predicted}`).join(' · ')
        : t('predictionResolution.youGuessed', { value: prediction.userPrediction });
    // Only predictions that carry their metric names can be scored.
    const resolveBtn =
      metrics.length > 0
        ? `<button class="prediction-resolve-btn" data-prediction-id="${escapeHtml(prediction.id)}">${escapeHtml(t('predictionResolution.record'))}</button>`
        : '';
    resultHtml = `
        <div class="prediction-card__pending">
          <span class="prediction-card__predicted">${escapeHtml(guesses)}</span>
          ${resolveBtn}
        </div>
      `;
  }

  return `
      <div class="prediction-card ${statusClass}">
        <div class="prediction-card__icon">${icon}</div>
        <div class="prediction-card__content">
          <p class="prediction-card__question">${escapeHtml(prediction.question)}</p>
          ${resultHtml}
          <span class="prediction-card__date">${date}</span>
        </div>
      </div>
    `;
}
