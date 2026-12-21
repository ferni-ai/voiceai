/**
 * Analytics Dashboard States, Dark Theme & Responsive Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module analytics-dashboard/styles-states-theme
 */

import type { AnalyticsCssTokens } from './types.js';

function part1(t: AnalyticsCssTokens): string {
  return `
      /* ========================================================================
         LOADING STATE
         ======================================================================== */
      .analytics__loading {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--ma-vastness, 89px) var(--ma-rest, 21px);
        min-height: 200px;
      }

      .analytics__loading-spinner {
        width: 32px;
        height: 32px;
        border: 3px solid var(--color-border-subtle, ${t.cBorderStrong});
        border-top-color: var(--color-accent-primary);
        border-radius: 50%;
        animation: analytics-spin ${t.d1} linear infinite;
        margin-bottom: var(--ma-breath, 13px);
      }

      @keyframes analytics-spin {
        to { transform: rotate(360deg); }
      }

      .analytics__loading-text {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted);
        margin: 0;
      }

      /* ========================================================================
         ERROR STATE
         ======================================================================== */
      .analytics__error {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--ma-vastness, 89px) var(--ma-rest, 21px);
        min-height: 200px;
        text-align: center;
      }

      .analytics__error-icon {
        color: var(--color-text-muted);
        opacity: 0.5;
        margin-bottom: var(--ma-breath, 13px);
      }

      .analytics__error-title {
        font-family: var(--font-body);
        font-size: var(--text-base, 1rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-1, 4px) 0;
      }

      .analytics__error-hint {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted);
        margin: 0;
      }

      /* ========================================================================
         DARK THEME
         ======================================================================== */
      [data-theme="midnight"] .analytics {
        background: var(--backdrop-page);
      }

      [data-theme="midnight"] .analytics__wrapper {
        background: var(--color-background-elevated);
      }

      [data-theme="midnight"] .analytics__title,
      [data-theme="midnight"] .analytics__card-value,
      [data-theme="midnight"] .analytics__chart-section h3,
      [data-theme="midnight"] .analytics__insights h3,
      [data-theme="midnight"] .analytics__insights-list strong {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .analytics__card,
      [data-theme="midnight"] .analytics__chart-section {
        background: var(--color-background-secondary);
      }

      [data-theme="midnight"] .analytics__export,
      [data-theme="midnight"] .analytics__close {
        background: var(--color-background-tertiary);
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .analytics__export:hover,
      [data-theme="midnight"] .analytics__close:hover {
        color: var(--color-text-primary);
      }

      /* Dark Theme Text - WCAG AA Compliant */
      [data-theme="midnight"] .analytics__card-label,
      [data-theme="midnight"] .analytics__card-subtext,
      [data-theme="midnight"] .analytics__chart-label,
      [data-theme="midnight"] .analytics__bar-label {
        color: var(--color-text-muted);
      }

      /* Insights text needs high contrast for readability */
      [data-theme="midnight"] .analytics__insights-list li {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .analytics__insights-list span {
        color: var(--color-text-secondary);
      }

      /* Dark Theme - Empty States */
      [data-theme="midnight"] .analytics__empty-title {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .analytics__empty-hint {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .analytics__empty-icon {
        color: var(--color-text-muted);
        opacity: 0.6;
      }`;
}

function part2(t: AnalyticsCssTokens): string {
  return `
      /* Dark Theme - Prediction Chart */
      [data-theme="midnight"] .analytics__accuracy-badge {
        background: var(--persona-tint);
        color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .analytics__prediction-area {
        fill: var(--persona-tint);
      }

      [data-theme="midnight"] .analytics__prediction-line {
        stroke: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .analytics__prediction-point {
        fill: var(--color-background-elevated);
        stroke: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .analytics__prediction-avg-value {
        color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .analytics__prediction-range span:first-child {
        color: var(--color-text-primary);
      }

      /* Dark Theme - Insight Icons */
      [data-theme="midnight"] .analytics__insight-icon-wrapper {
        background: var(--color-background-secondary);
        color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .analytics__insight-icon-wrapper--tip {
        background: var(--persona-tint);
        color: var(--color-semantic-warning);
      }

      /* ========================================================================
         MOBILE RESPONSIVE - Small Screens
         ======================================================================== */
      @media (max-width: 480px) {
        .analytics__wrapper {
          max-height: 95vh;
          border-radius: var(--radius-xl, 16px) var(--radius-xl, 16px) 0 0;
          margin-top: auto;
        }

        .analytics__header {
          padding: var(--space-4, 16px);
        }

        .analytics__title {
          font-size: var(--text-lg, 1.125rem);
        }

        .analytics__overview {
          grid-template-columns: repeat(2, 1fr);
          gap: var(--space-2, 8px);
          padding: var(--space-3, 12px) var(--space-4, 16px);
        }

        .analytics__card {
          padding: var(--space-2, 8px);
        }

        .analytics__card-value {
          font-size: var(--text-lg, 1.125rem);
        }

        .analytics__charts {
          grid-template-columns: 1fr;
          padding: var(--space-3, 12px) var(--space-4, 16px);
        }

        .analytics__insights {
          padding: var(--space-3, 12px) var(--space-4, 16px);
        }

        .analytics__prediction-section {
          padding: 0 var(--space-4, 16px) var(--space-3, 12px);
        }
      }

      /* Very small screens (320px) */
      @media (max-width: 375px) {
        .analytics__wrapper {
          max-height: 100vh;
          border-radius: 0;
        }

        .analytics__overview {
          gap: var(--space-1, 4px);
          padding: var(--space-2, 8px) var(--space-3, 12px);
        }

        .analytics__card {
          padding: var(--space-1, 4px) var(--space-2, 8px);
        }

        .analytics__card-icon {
          width: 20px;
          height: 20px;
        }

        .analytics__card-value {
          font-size: var(--text-base, 1rem);
        }

        .analytics__card-label {
          font-size: ${t.fs1};
        }
      }`;
}

export function getAnalyticsThemeStyles(t: AnalyticsCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
