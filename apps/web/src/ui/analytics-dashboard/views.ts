/**
 * Analytics Dashboard View Builders
 *
 * Builds HTML for loading, error, and main dashboard states.
 *
 * @module analytics-dashboard/views
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { renderMoodChart, renderPredictionTrendChart, renderStreakChart } from './charts.js';
import { CLOSE_ICON, ERROR_ICON, EXPORT_ICON, OVERVIEW_ICONS } from './icons.js';
import { renderGrowthSection, renderInsightsList } from './sections.js';
import type { AnalyticsDashboardData } from './types.js';

function renderOverviewCard(label: string, value: string, icon: string): string {
  return `
      <div class="analytics__card">
        <div class="analytics__card-icon">${OVERVIEW_ICONS[icon] ?? ''}</div>
        <div class="analytics__card-value">${value}</div>
        <div class="analytics__card-label">${label}</div>
      </div>
    `;
}

export function renderLoadingHtml(): string {
  return `
      <header class="analytics__header">
        <h2 class="analytics__title">${t('analyticsDashboard.title')}</h2>
        <div class="analytics__actions" role="button" tabindex="0">
          <button class="analytics__close" aria-label="${t('accessibility.closeDashboard')}">
            ${CLOSE_ICON}
          </button>
        </div>
      </header>
      <div class="analytics__loading">
        <div class="analytics__loading-spinner"></div>
        <p class="analytics__loading-text">${t('analyticsDashboard.loading')}</p>
      </div>
    `;
}

export function renderErrorHtml(message: string): string {
  return `
      <header class="analytics__header">
        <h2 class="analytics__title">${t('analyticsDashboard.title')}</h2>
        <div class="analytics__actions" role="button" tabindex="0">
          <button class="analytics__close" aria-label="${t('accessibility.closeDashboard')}">
            ${CLOSE_ICON}
          </button>
        </div>
      </header>
      <div class="analytics__error">
        <div class="analytics__error-icon">
          ${ERROR_ICON}
        </div>
        <p class="analytics__error-title">${message}</p>
        <p class="analytics__error-hint">${t('analyticsDashboard.errorHint')}</p>
      </div>
    `;
}

export function renderDashboardContent(data: AnalyticsDashboardData): string {
  return `
      <header class="analytics__header">
        <h2 class="analytics__title">${t('analyticsDashboard.title')}</h2>
        <div class="analytics__actions" role="button" tabindex="0">
          <button class="analytics__export" aria-label="${t('accessibility.exportData')}">
            ${EXPORT_ICON}
          </button>
          <button class="analytics__close" aria-label="${t('accessibility.closeDashboard')}">
            ${CLOSE_ICON}
          </button>
        </div>
      </header>

      <div class="analytics__overview">
        ${renderOverviewCard(t('analyticsDashboard.daysActive'), data.totalDays.toString(), 'calendar')}
        ${renderOverviewCard(t('analyticsDashboard.ritualsCompleted'), data.totalRituals.toString(), 'check')}
        ${renderOverviewCard(t('analyticsDashboard.longestStreak'), tp('analyticsDashboard.streakDays', data.currentLongestStreak), 'flame')}
        ${renderOverviewCard(t('analyticsDashboard.predictionAccuracy'), data.predictionAccuracy ? `${data.predictionAccuracy}%` : '—', 'target')}
      </div>

      <div class="analytics__charts">
        <section class="analytics__chart-section">
          <h3>${t('analyticsDashboard.moodOverTime')}</h3>
          ${renderMoodChart(data.moodTrends)}
        </section>

        <section class="analytics__chart-section">
          <h3>${t('analyticsDashboard.streakProgress')}</h3>
          ${renderStreakChart(data.streakTrends)}
        </section>
      </div>

      ${
        data.predictionTrends.length > 0
          ? `
        <div class="analytics__prediction-section">
          <section class="analytics__chart-section analytics__chart-section--full">
            <div class="analytics__section-header">
              <h3>${t('analyticsDashboard.predictionAccuracyTrend')}</h3>
              <span class="analytics__accuracy-badge">${data.predictionAccuracy !== null ? t('analyticsDashboard.accuracyOverall', { accuracy: data.predictionAccuracy }) : t('analyticsDashboard.noData')}</span>
            </div>
            ${renderPredictionTrendChart(data.predictionTrends)}
          </section>
        </div>
      `
          : ''
      }

      ${data.growthSummary ? renderGrowthSection(data.growthSummary, data.growthInsights) : ''}

      <div class="analytics__insights">
        <h3>${t('analyticsDashboard.insights')}</h3>
        ${renderInsightsList(data)}
      </div>
    `;
}
