/**
 * Activity Chart, Error & Media Query Styles for Relationship Insights
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module ui/relationship-insights/styles-activity
 */

import type { RelationshipInsightsCssTokens } from './types.js';

export function getRelationshipInsightsActivityStyles(t: RelationshipInsightsCssTokens): string {
  return `

    /* =========================================================================
       ACTIVITY CHART
       ========================================================================= */
    
    .ri-activity {
      margin-bottom: var(--space-4, 1rem);
    }

    .ri-activity-title {
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: ${t.textMuted};
      margin-bottom: var(--space-3, 0.75rem);
    }

    .ri-activity-grid {
      display: grid;
      grid-template-columns: repeat(7, 1fr);
      gap: var(--space-1, 0.25rem);
    }

    .ri-activity-cell {
      aspect-ratio: 1;
      border-radius: var(--radius-sm, 0.25rem);
      background: ${t.bgTertiary06};
    }

    .ri-activity-cell.level-1 {
      background: ${t.activityLevel1};
    }

    .ri-activity-cell.level-2 {
      background: ${t.activityLevel2};
    }

    .ri-activity-cell.level-3 {
      background: ${t.activityLevel3};
    }

    .ri-activity-cell.level-4 {
      background: ${t.personaPrimary};
    }

    .ri-activity-legend {
      display: flex;
      justify-content: flex-end;
      align-items: center;
      gap: var(--space-1, 0.25rem);
      margin-top: var(--space-2, 0.5rem);
      font-size: var(--text-xxs, 0.625rem);
      color: ${t.textMuted};
    }

    .ri-activity-legend-cell {
      width: 10px;
      height: 10px;
      border-radius: 2px;
    }

    /* =========================================================================
       ERROR STATE
       ========================================================================= */
    
    .ri-error {
      text-align: center;
      padding: var(--space-8, 2rem);
      color: ${t.errorColor};
    }

    /* =========================================================================
       RESPONSIVE
       ========================================================================= */
    
    @media (max-width: 480px) {
      .relationship-insights-modal {
        width: 100%;
        max-width: none;
        max-height: 95vh;
        border-radius: var(--radius-xl, 1.25rem) var(--radius-xl, 1.25rem) 0 0;
        margin-top: auto;
      }

      .ri-stats-grid {
        grid-template-columns: 1fr 1fr;
      }
    }

    /* =========================================================================
       REDUCED MOTION
       ========================================================================= */
    
    @media (prefers-reduced-motion: reduce) {
      .relationship-insights-overlay,
      .relationship-insights-modal,
      .ri-tab,
      .ri-insight,
      .ri-spinner,
      .ri-chart-bar-fill {
        transition: none;
        animation: none;
      }
    }
  `;
}
