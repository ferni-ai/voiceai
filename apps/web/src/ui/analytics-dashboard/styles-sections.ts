/**
 * Analytics Dashboard Insights & Prediction Trend Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module analytics-dashboard/styles-sections
 */

import type { AnalyticsCssTokens } from './types.js';

function part1(t: AnalyticsCssTokens): string {
  return `
      /* ========================================================================
         INSIGHTS
         ======================================================================== */
      .analytics__insights {
        padding: var(--ma-rest, 21px) var(--ma-silence, 34px);
        border-top: 1px solid var(--color-border-subtle, ${t.cBorderSubtle});
      }

      .analytics__insights h3 {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0 0 var(--ma-breath, 13px) 0;
      }

      .analytics__insights-list {
        margin: 0;
        padding: 0;
        list-style: none;
      }

      .analytics__insight-item {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px) 0;
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        border-bottom: 1px solid var(--color-border-subtle, ${t.cBorderSubtle});
      }

      .analytics__insight-item:last-child {
        border-bottom: none;
      }

      .analytics__insight-icon-wrapper {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        border-radius: var(--radius-md, 0.5rem);
        background: var(--color-background-secondary);
        color: var(--color-accent-primary);
        flex-shrink: 0;
      }

      .analytics__insight-icon-wrapper--tip {
        background: var(--persona-tint, ${t.cPersonaTint});
        color: var(--color-semantic-warning);
      }

      .analytics__insight-content {
        display: flex;
        flex-direction: column;
        gap: 2px;
        flex: 1;
      }

      .analytics__insight-label {
        color: var(--color-text-muted);
        font-size: var(--text-xs, 0.75rem);
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .analytics__insight-value {
        color: var(--color-text-primary);
        font-weight: var(--font-weight-medium, 500);
      }

      .analytics__insight-item--tip {
        color: var(--color-text-secondary);
      }

      .analytics__insight-text {
        flex: 1;
        line-height: 1.4;
      }

      .analytics__insights-empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: var(--ma-silence, 34px) var(--ma-rest, 21px);
      }

      /* Legacy support */
      .analytics__insights-list li {
        padding: var(--space-2, 8px) 0;
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
        border-bottom: 1px solid var(--color-border-subtle, ${t.cBorderSubtle});
      }

      .analytics__insights-list li:last-child {
        border-bottom: none;
      }

      .analytics__insights-list strong {
        color: var(--color-text-primary);
      }`;
}

function part2(t: AnalyticsCssTokens): string {
  return `
      /* ========================================================================
         PREDICTION TREND CHART
         ======================================================================== */
      .analytics__prediction-section {
        padding: 0 var(--ma-silence, 34px) var(--ma-rest, 21px);
      }

      .analytics__chart-section--full {
        grid-column: 1 / -1;
      }

      .analytics__section-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: var(--ma-breath, 13px);
      }

      .analytics__section-header h3 {
        margin: 0;
      }

      .analytics__accuracy-badge {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-accent-primary);
        background: var(--persona-tint);
        padding: var(--space-1, 4px) var(--space-2, 8px);
        border-radius: var(--radius-full, 9999px);
      }

      .analytics__prediction-chart {
        display: flex;
        flex-direction: column;
        gap: var(--ma-breath, 13px);
      }

      .analytics__prediction-chart svg {
        width: 100%;
        height: auto;
        overflow: visible;
      }

      .analytics__grid-line {
        stroke: var(--color-border-subtle, ${t.cBorderStrong});
        stroke-dasharray: 4 4;
      }

      .analytics__prediction-area {
        fill: var(--persona-tint);
      }

      .analytics__prediction-line {
        stroke: var(--color-accent-primary);
        stroke-linecap: round;
        stroke-linejoin: round;
      }

      .analytics__prediction-point {
        fill: var(--color-background-elevated);
        stroke: var(--color-accent-primary);
        stroke-width: 2;
      }

      .analytics__prediction-summary {
        display: flex;
        justify-content: space-around;
        text-align: center;
      }

      .analytics__prediction-avg,
      .analytics__prediction-range {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .analytics__prediction-avg-value {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-accent-primary);
      }

      .analytics__prediction-avg-label,
      .analytics__prediction-range-label {
        font-family: var(--font-primary, 'Inter', sans-serif);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
      }

      .analytics__prediction-range span:first-child {
        font-family: var(--font-primary, 'Inter', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
      }`;
}

export function getAnalyticsSectionStyles(t: AnalyticsCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
