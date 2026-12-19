/**
 * Analytics Dashboard Growth Section & Reduced Motion Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module analytics-dashboard/styles-growth
 */

import { DURATION } from '../../config/animation-constants.js';
import type { AnalyticsCssTokens } from './types.js';

function part1(t: AnalyticsCssTokens): string {
  return `
      /* ========================================================================
         GROWTH SECTION
         ======================================================================== */
      .analytics__growth-section {
        padding: var(--ma-rest, 21px) var(--ma-silence, 34px);
        border-top: 1px solid var(--color-border-subtle, ${t.cBorderSubtle});
      }

      .analytics__growth-section .analytics__section-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: var(--ma-breath, 13px);
      }

      .analytics__growth-section h3 {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
      }

      .analytics__growth-section h4 {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-muted);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        margin: 0 0 var(--space-2, 8px) 0;
      }

      .analytics__growth-score {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: var(--space-2, 8px) var(--space-4, 16px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg, 0.75rem);
        border: 2px solid var(--score-color);
      }

      .analytics__growth-score-value {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--score-color);
      }

      .analytics__growth-score-label {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
      }

      .analytics__growth-stats {
        display: flex;
        gap: var(--ma-breath, 13px);
        margin-bottom: var(--ma-rest, 21px);
      }

      .analytics__growth-stat {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: var(--ma-breath, 13px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg, 0.75rem);
      }

      .analytics__growth-stat-icon {
        color: var(--color-accent-primary);
        margin-bottom: var(--space-2, 8px);
      }

      .analytics__growth-stat-value {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-text-primary);
      }

      .analytics__growth-stat-label {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
      }

      .analytics__growth-areas {
        margin-bottom: var(--ma-rest, 21px);
      }

      .analytics__growth-area {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: var(--space-2, 8px) var(--space-3, 12px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-md, 0.5rem);
        margin-bottom: var(--space-2, 8px);
      }

      .analytics__growth-area:last-child {
        margin-bottom: 0;
      }

      .analytics__growth-area-name {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
        text-transform: capitalize;
      }

      .analytics__growth-area-count {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
      }

      .analytics__growth-recent {
        margin-top: var(--ma-breath, 13px);
      }

      .analytics__growth-insight {
        display: flex;
        align-items: flex-start;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-md, 0.5rem);
        margin-bottom: var(--space-2, 8px);
      }`;
}

function part2(t: AnalyticsCssTokens): string {
  return `
      .analytics__growth-insight:last-child {
        margin-bottom: 0;
      }

      .analytics__growth-insight-icon {
        flex-shrink: 0;
        width: 28px;
        height: 28px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--persona-tint, ${t.cPersonaTint});
        color: var(--color-accent-primary);
        border-radius: var(--radius-md, 0.5rem);
      }

      .analytics__growth-insight-content {
        flex: 1;
        min-width: 0;
      }

      .analytics__growth-insight-area {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-muted);
        text-transform: uppercase;
        letter-spacing: 0.03em;
        margin-bottom: var(--space-1, 4px);
      }

      .analytics__growth-insight-change {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
      }

      .analytics__growth-before {
        color: var(--color-text-muted);
        text-decoration: line-through;
        opacity: 0.7;
      }

      .analytics__growth-arrow {
        color: var(--color-accent-primary);
        font-weight: bold;
      }

      .analytics__growth-after {
        color: var(--color-text-primary);
        font-weight: var(--font-weight-medium, 500);
      }

      .analytics__growth-insight-confidence {
        flex-shrink: 0;
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-accent-primary);
        background: var(--persona-tint, ${t.cPersonaTint});
        padding: var(--space-1, 4px) var(--space-2, 8px);
        border-radius: var(--radius-full, 9999px);
      }

      .analytics__growth-empty {
        text-align: center;
        padding: var(--ma-rest, 21px);
        color: var(--color-text-muted);
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
      }

      .analytics__growth-empty p {
        margin: 0;
      }

      /* Dark Theme - Growth Section */
      [data-theme="midnight"] .analytics__growth-section h3,
      [data-theme="midnight"] .analytics__growth-stat-value,
      [data-theme="midnight"] .analytics__growth-area-name,
      [data-theme="midnight"] .analytics__growth-after {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .analytics__growth-stat,
      [data-theme="midnight"] .analytics__growth-area,
      [data-theme="midnight"] .analytics__growth-insight,
      [data-theme="midnight"] .analytics__growth-score {
        background: var(--color-background-secondary);
      }

      [data-theme="midnight"] .analytics__growth-insight-icon {
        background: var(--persona-tint);
        color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .analytics__growth-insight-confidence {
        background: var(--persona-tint);
        color: var(--color-accent-secondary);
      }

      [data-theme="midnight"] .analytics__growth-arrow {
        color: var(--color-accent-secondary);
      }

      /* ========================================================================
         REDUCED MOTION
         ======================================================================== */
      @media (prefers-reduced-motion: reduce) {
        .analytics {
          transition: opacity ${DURATION.FAST}ms linear;
        }

        .analytics__mood-bar-fill,
        .analytics__streak-bar-fill {
          transition: none;
          height: var(--bar-height);
        }
      }
    `;
}

export function getAnalyticsGrowthStyles(t: AnalyticsCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
