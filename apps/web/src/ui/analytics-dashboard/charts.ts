/**
 * Analytics Dashboard Chart Renderers
 *
 * Renders mood bar chart, streak bar chart, and prediction accuracy SVG line chart.
 *
 * @module analytics-dashboard/charts
 */

import { formatDate, t } from '../../i18n/index.js';
import { EMPTY_MOOD_ICON, EMPTY_STREAK_ICON } from './icons.js';
import {
  MOOD_COLORS,
  MOOD_VALUES,
  type MoodTrend,
  type PredictionAccuracyTrend,
  type StreakTrend,
} from './types.js';

export function renderMoodChart(trends: MoodTrend[]): string {
  if (trends.length === 0) {
    return `
        <div class="analytics__chart-empty">
          <div class="analytics__empty-icon">
            ${EMPTY_MOOD_ICON}
          </div>
          <p class="analytics__empty-title">${t('analyticsDashboard.noMoodData')}</p>
          <p class="analytics__empty-hint">${t('analyticsDashboard.noMoodHint')}</p>
        </div>
      `;
  }

  // Take last 14 days
  const recent = trends.slice(-14);
  const maxValue = 5;

  return `
      <div class="analytics__mood-chart">
        ${recent
          .map((trend, i) => {
            const value = MOOD_VALUES[trend.mood] ?? 3;
            const height = (value / maxValue) * 100;
            const color = MOOD_COLORS[trend.mood] ?? 'var(--color-text-muted)';
            const day = formatDate(new Date(trend.date), { weekday: 'narrow' });

            return `
            <div class="analytics__mood-bar" style="--bar-height: ${height}%; --bar-color: ${color}; --bar-delay: ${i * 30}ms">
              <div class="analytics__mood-bar-fill"></div>
              <span class="analytics__mood-bar-label">${day}</span>
            </div>
          `;
          })
          .join('')}
      </div>
    `;
}

export function renderStreakChart(trends: StreakTrend[]): string {
  if (trends.length === 0) {
    return `
        <div class="analytics__chart-empty">
          <div class="analytics__empty-icon">
            ${EMPTY_STREAK_ICON}
          </div>
          <p class="analytics__empty-title">${t('analyticsDashboard.noStreaks')}</p>
          <p class="analytics__empty-hint">${t('analyticsDashboard.noStreaksHint')}</p>
        </div>
      `;
  }

  // Group by date and sum
  const byDate = new Map<string, number>();
  for (const trend of trends) {
    byDate.set(trend.date, (byDate.get(trend.date) ?? 0) + trend.count);
  }

  const dates = Array.from(byDate.entries()).slice(-14);
  const maxValue = Math.max(...dates.map(([, v]) => v), 1);

  return `
      <div class="analytics__streak-chart">
        ${dates
          .map(([date, count], i) => {
            const height = (count / maxValue) * 100;
            const day = formatDate(new Date(date), { weekday: 'narrow' });

            return `
            <div class="analytics__streak-bar" style="--bar-height: ${height}%; --bar-delay: ${i * 30}ms">
              <div class="analytics__streak-bar-fill"></div>
              <span class="analytics__streak-bar-label">${day}</span>
            </div>
          `;
          })
          .join('')}
      </div>
    `;
}

export function renderPredictionTrendChart(trends: PredictionAccuracyTrend[]): string {
  if (trends.length === 0) {
    return `<div class="analytics__chart-empty">${t('analyticsDashboard.noPredictionData')}</div>`;
  }

  // Take last 14 days
  const recent = trends.slice(-14);

  // Calculate SVG line chart path
  const width = 300;
  const height = 80;
  const padding = 10;
  const chartWidth = width - padding * 2;
  const chartHeight = height - padding * 2;

  const points = recent.map((trend, i) => {
    const x = padding + (i / (recent.length - 1 || 1)) * chartWidth;
    const y = padding + chartHeight - (trend.accuracy / 100) * chartHeight;
    return { x, y, accuracy: trend.accuracy, date: trend.date };
  });

  // Create path
  const pathD = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ');

  // Create area fill path
  const areaD = `${pathD} L ${points[points.length - 1]?.x ?? padding} ${height - padding} L ${padding} ${height - padding} Z`;

  // Calculate average
  const avgAccuracy = Math.round(
    recent.reduce((sum, trend) => sum + trend.accuracy, 0) / recent.length
  );

  return `
      <div class="analytics__prediction-chart">
        <svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet">
          <!-- Grid lines -->
          <line x1="${padding}" y1="${padding}" x2="${width - padding}" y2="${padding}" class="analytics__grid-line" />
          <line x1="${padding}" y1="${height / 2}" x2="${width - padding}" y2="${height / 2}" class="analytics__grid-line" />
          <line x1="${padding}" y1="${height - padding}" x2="${width - padding}" y2="${height - padding}" class="analytics__grid-line" />
          
          <!-- Area fill -->
          <path d="${areaD}" class="analytics__prediction-area" />
          
          <!-- Line -->
          <path d="${pathD}" class="analytics__prediction-line" fill="none" stroke-width="2" />
          
          <!-- Points -->
          ${points
            .map(
              (p) => `
            <circle cx="${p.x}" cy="${p.y}" r="4" class="analytics__prediction-point" />
          `
            )
            .join('')}
        </svg>
        
        <div class="analytics__prediction-summary">
          <div class="analytics__prediction-avg">
            <span class="analytics__prediction-avg-value">${avgAccuracy}%</span>
            <span class="analytics__prediction-avg-label">${t('analyticsDashboard.average')}</span>
          </div>
          <div class="analytics__prediction-range">
            <span>${Math.min(...recent.map((trend) => trend.accuracy))}% - ${Math.max(...recent.map((trend) => trend.accuracy))}%</span>
            <span class="analytics__prediction-range-label">${t('analyticsDashboard.range')}</span>
          </div>
        </div>
      </div>
    `;
}
