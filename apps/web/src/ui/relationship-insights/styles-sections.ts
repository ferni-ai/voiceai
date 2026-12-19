/**
 * Breakdown, Strength Chart & Insights List Styles for Relationship Insights
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module ui/relationship-insights/styles-sections
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { RelationshipInsightsCssTokens } from './types.js';

function breakdownAndChartStyles(t: RelationshipInsightsCssTokens): string {
  return `

    /* =========================================================================
       BREAKDOWN
       ========================================================================= */
    
    .ri-breakdown {
      background: ${t.bgSecondary};
      border-radius: var(--radius-lg, 1rem);
      padding: var(--space-4, 1rem);
      margin-bottom: var(--space-5, 1.25rem);
    }

    .ri-breakdown-title {
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: ${t.textMuted};
      margin-bottom: var(--space-3, 0.75rem);
    }

    .ri-breakdown-items {
      display: flex;
      flex-direction: column;
      gap: var(--space-2, 0.5rem);
    }

    .ri-breakdown-item {
      display: flex;
      align-items: center;
      gap: var(--space-2, 0.5rem);
    }

    .ri-breakdown-icon {
      width: 20px;
      height: 20px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: ${t.textMuted};
    }

    .ri-breakdown-icon svg {
      width: 16px;
      height: 16px;
    }

    .ri-breakdown-label {
      flex: 1;
      font-size: var(--text-sm, 0.875rem);
      color: ${t.textSecondary};
    }

    .ri-breakdown-value {
      font-size: var(--text-sm, 0.875rem);
      font-weight: 600;
      color: ${t.textPrimary};
    }

    /* =========================================================================
       STRENGTH CHART
       ========================================================================= */
    
    .ri-strength-chart {
      margin-bottom: var(--space-5, 1.25rem);
    }

    .ri-chart-title {
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: ${t.textMuted};
      margin-bottom: var(--space-3, 0.75rem);
    }

    .ri-chart-bars {
      display: flex;
      flex-direction: column;
      gap: var(--space-2, 0.5rem);
    }

    .ri-chart-bar {
      display: flex;
      align-items: center;
      gap: var(--space-2, 0.5rem);
    }

    .ri-chart-bar-label {
      width: 60px;
      font-size: var(--text-xs, 0.75rem);
      color: ${t.textMuted};
    }

    .ri-chart-bar-track {
      flex: 1;
      height: 8px;
      background: ${t.bgTertiary06};
      border-radius: var(--radius-full, 9999px);
      overflow: hidden;
    }

    .ri-chart-bar-fill {
      height: 100%;
      border-radius: var(--radius-full, 9999px);
      transition: width ${DURATION.SLOW}ms ${EASING.STANDARD};
    }

    .ri-chart-bar-value {
      width: 30px;
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      color: ${t.textSecondary};
      text-align: right;
    }`;
}

function insightsListStyles(t: RelationshipInsightsCssTokens): string {
  return `

    /* =========================================================================
       INSIGHTS LIST
       ========================================================================= */
    
    .ri-insights {
      display: flex;
      flex-direction: column;
      gap: var(--space-3, 0.75rem);
    }

    .ri-insight {
      display: flex;
      gap: var(--space-3, 0.75rem);
      padding: var(--space-3, 0.75rem);
      background: ${t.bgSecondary};
      border-radius: var(--radius-lg, 1rem);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .ri-insight:hover {
      background: ${t.bgElevated};
      box-shadow: var(--shadow-sm);
    }

    .ri-insight-priority {
      width: 4px;
      border-radius: var(--radius-full, 9999px);
      flex-shrink: 0;
    }

    .ri-insight-content {
      flex: 1;
      min-width: 0;
    }

    .ri-insight-title {
      font-size: var(--text-sm, 0.875rem);
      font-weight: 600;
      color: ${t.textPrimary};
      margin-bottom: var(--space-0-5, 0.125rem);
    }

    .ri-insight-desc {
      font-size: var(--text-xs, 0.75rem);
      color: ${t.textMuted};
      line-height: 1.4;
    }

    .ri-insight-contact {
      font-size: var(--text-xs, 0.75rem);
      color: var(--color-accent-text);
      font-weight: 500;
      margin-top: var(--space-1, 0.25rem);
    }

    .ri-insight-arrow {
      color: ${t.textMuted};
      align-self: center;
    }

    .ri-empty {
      text-align: center;
      padding: var(--space-8, 2rem);
      color: ${t.textMuted};
    }

    .ri-empty-icon {
      margin-bottom: var(--space-3, 0.75rem);
      opacity: 0.4;
    }`;
}

export function getRelationshipInsightsSectionStyles(
  tokens: RelationshipInsightsCssTokens
): string {
  return breakdownAndChartStyles(tokens) + insightsListStyles(tokens);
}
