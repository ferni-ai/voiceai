/**
 * Analytics Dashboard Insight & Growth Sections
 *
 * Renders engagement insights list and growth summary/recent insights sections.
 *
 * @module analytics-dashboard/sections
 */

import { t } from '../../i18n/index.js';
import { tp } from '../../i18n/plural.js';
import { EMPTY_INSIGHTS_ICON, GROWTH_ICONS, INSIGHT_ICONS } from './icons.js';
import {
  escapeHtml,
  type AnalyticsDashboardData,
  type GrowthInsight,
  type GrowthSummary,
} from './types.js';

export function renderInsightsList(data: AnalyticsDashboardData): string {
  const hasInsights =
    Boolean(data.bestDay) ||
    Boolean(data.mostConsistentRitual) ||
    data.improvementAreas.length > 0;

  if (!hasInsights) {
    return `
        <div class="analytics__insights-empty">
          <div class="analytics__empty-icon">
            ${EMPTY_INSIGHTS_ICON}
          </div>
          <p class="analytics__empty-title">${t('analyticsDashboard.insightsEmpty')}</p>
          <p class="analytics__empty-hint">${t('analyticsDashboard.insightsEmptyHint')}</p>
        </div>
      `;
  }

  const items: string[] = [];

  if (data.bestDay) {
    items.push(`<li class="analytics__insight-item">
        <div class="analytics__insight-icon-wrapper">${INSIGHT_ICONS.calendar}</div>
        <div class="analytics__insight-content">
          <span class="analytics__insight-label">${t('analyticsDashboard.bestDay')}</span>
          <span class="analytics__insight-value">${escapeHtml(data.bestDay)}</span>
        </div>
      </li>`);
  }

  if (data.mostConsistentRitual) {
    items.push(`<li class="analytics__insight-item">
        <div class="analytics__insight-icon-wrapper">${INSIGHT_ICONS.flame}</div>
        <div class="analytics__insight-content">
          <span class="analytics__insight-label">${t('analyticsDashboard.mostConsistent')}</span>
          <span class="analytics__insight-value">${escapeHtml(data.mostConsistentRitual)}</span>
        </div>
      </li>`);
  }

  for (const area of data.improvementAreas) {
    items.push(`<li class="analytics__insight-item analytics__insight-item--tip">
        <div class="analytics__insight-icon-wrapper analytics__insight-icon-wrapper--tip">${INSIGHT_ICONS.lightbulb}</div>
        <span class="analytics__insight-text">${escapeHtml(area)}</span>
      </li>`);
  }

  return `<ul class="analytics__insights-list">${items.join('')}</ul>`;
}

export function renderGrowthSection(summary: GrowthSummary, _insights?: GrowthInsight[]): string {
  // Render growth score as a visual indicator
  const scoreColor =
    summary.growthScore >= 70
      ? 'var(--color-semantic-success)'
      : summary.growthScore >= 40
        ? 'var(--color-semantic-warning)'
        : 'var(--color-text-muted)';

  // Render top growth areas
  const topAreas = summary.topGrowthAreas
    .slice(0, 3)
    .map(
      (area) => `
        <div class="analytics__growth-area">
          <span class="analytics__growth-area-name">${escapeHtml(area.area)}</span>
          <span class="analytics__growth-area-count">${tp('analyticsDashboard.insightCount', area.count)}</span>
        </div>
      `
    )
    .join('');

  // Render recent insights
  const recentInsightsList =
    summary.recentInsights.length > 0
      ? summary.recentInsights
          .slice(0, 3)
          .map(
            (insight) => `
          <div class="analytics__growth-insight">
            <div class="analytics__growth-insight-icon">${GROWTH_ICONS.sparkle}</div>
            <div class="analytics__growth-insight-content">
              <div class="analytics__growth-insight-area">${escapeHtml(insight.area)}</div>
              <div class="analytics__growth-insight-change">
                <span class="analytics__growth-before">${escapeHtml(insight.before)}</span>
                <span class="analytics__growth-arrow">→</span>
                <span class="analytics__growth-after">${escapeHtml(insight.after)}</span>
              </div>
            </div>
            <div class="analytics__growth-insight-confidence" title="${t('analyticsDashboard.confidenceTitle', { confidence: insight.confidence })}">
              ${Math.round(insight.confidence)}%
            </div>
          </div>
        `
          )
          .join('')
      : `<div class="analytics__growth-empty">
            <p>${t('analyticsDashboard.growthEmpty')}</p>
          </div>`;

  return `
      <div class="analytics__growth-section">
        <div class="analytics__section-header">
          <h3>${t('analyticsDashboard.yourGrowth')}</h3>
          <div class="analytics__growth-score" style="--score-color: ${scoreColor}">
            <span class="analytics__growth-score-value">${summary.growthScore}</span>
            <span class="analytics__growth-score-label">${t('analyticsDashboard.growthScore')}</span>
          </div>
        </div>

        <div class="analytics__growth-stats">
          <div class="analytics__growth-stat">
            <div class="analytics__growth-stat-icon">${GROWTH_ICONS.growth}</div>
            <div class="analytics__growth-stat-value">${summary.totalInsights}</div>
            <div class="analytics__growth-stat-label">${t('analyticsDashboard.totalInsights')}</div>
          </div>
          <div class="analytics__growth-stat">
            <div class="analytics__growth-stat-icon">${GROWTH_ICONS.trend}</div>
            <div class="analytics__growth-stat-value">${summary.resonatedInsights}</div>
            <div class="analytics__growth-stat-label">${t('analyticsDashboard.resonated')}</div>
          </div>
        </div>

        ${
          summary.topGrowthAreas.length > 0
            ? `
          <div class="analytics__growth-areas">
            <h4>${t('analyticsDashboard.topGrowthAreas')}</h4>
            ${topAreas}
          </div>
        `
            : ''
        }

        <div class="analytics__growth-recent">
          <h4>${t('analyticsDashboard.recentGrowth')}</h4>
          ${recentInsightsList}
        </div>
      </div>
    `;
}
