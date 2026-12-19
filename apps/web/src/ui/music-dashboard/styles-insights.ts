/**
 * Music Dashboard Insights Styles
 *
 * Stats grid, affinities, milestones, memorable moments, and persona stats.
 *
 * @module music-dashboard/styles-insights
 */

import { DURATION, EASING } from '../../config/animation-constants.js';

function statsAndAffinitiesStyles(): string {
  return `      /* Stats Grid */
      .music-dashboard__stats-grid {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: var(--space-3);
      }

      .music-dashboard__stat {
        text-align: center;
        padding: var(--space-3) var(--space-2);
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg);
      }

      .music-dashboard__stat-value {
        display: block;
        font-family: var(--font-display);
        font-size: var(--text-2xl);
        font-weight: var(--font-weight-bold);
        color: var(--color-text-secondary);
      }

      .music-dashboard__stat-label {
        display: block;
        font-size: var(--text-2xs);
        color: var(--color-text-muted);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider);
      }

      .music-dashboard__favorite {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: var(--space-3) 0 0 0;
        text-align: center;
      }

      /* Affinities */
      .music-dashboard__affinities {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .music-dashboard__affinity {
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg);
        padding: var(--space-3);
      }

      .music-dashboard__affinity-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: var(--space-2);
      }

      .music-dashboard__affinity-name {
        font-weight: var(--font-weight-semibold);
        font-size: var(--text-base);
        color: var(--color-text-primary);
      }

      .music-dashboard__affinity-score {
        font-weight: var(--font-weight-bold);
        font-size: var(--text-base);
        color: var(--color-text-secondary);
      }

      .music-dashboard__affinity--growth .music-dashboard__affinity-score {
        color: var(--color-semantic-warning);
      }

      .music-dashboard__affinity-bar {
        height: 6px;
        background: var(--color-background-elevated);
        border-radius: var(--radius-xs);
        overflow: hidden;
        margin-bottom: var(--space-2);
      }

      .music-dashboard__affinity-fill {
        height: 100%;
        background: var(--persona-primary);
        border-radius: var(--radius-xs);
      }

      .music-dashboard__affinity--growth .music-dashboard__affinity-fill {
        background: var(--color-semantic-warning);
      }

      .music-dashboard__affinity-note {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }

      /* Milestones */
      .music-dashboard__next-milestone {
        background: linear-gradient(135deg, 
          var(--persona-tint),
          transparent
        );
        border: var(--glass-border-subtle);
        border-radius: var(--radius-lg);
        padding: var(--space-3);
        margin-bottom: var(--space-3);
      }

      .music-dashboard__next-label {
        font-size: var(--text-2xs);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-muted);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider);
      }

      .music-dashboard__next-name {
        display: block;
        font-family: var(--font-display);
        font-size: var(--text-lg);
        font-weight: var(--font-weight-bold);
        color: var(--color-text-primary);
        margin: var(--space-1) 0;
      }

      .music-dashboard__next-bar {
        height: 8px;
        background: var(--color-background-elevated);
        border-radius: var(--radius-xs);
        overflow: hidden;
        margin-bottom: var(--space-1);
      }

      .music-dashboard__next-fill {
        height: 100%;
        background: var(--persona-primary);
        border-radius: var(--radius-xs);
        transition: width ${DURATION.SLOW}ms ${EASING.STANDARD};
      }
`;
}

function milestonesAndMomentsStyles(): string {
  return `      .music-dashboard__next-desc {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }

      .music-dashboard__milestones {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }

      .music-dashboard__milestone {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-2) var(--space-3);
        background: var(--color-background-secondary);
        border-radius: var(--radius-md);
      }

      .music-dashboard__milestone-icon {
        font-size: var(--text-xl);
      }

      .music-dashboard__milestone-content {
        flex: 1;
      }

      .music-dashboard__milestone-name {
        display: block;
        font-weight: var(--font-weight-semibold);
        font-size: var(--text-sm);
        color: var(--color-text-primary);
      }

      .music-dashboard__milestone-desc {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }

      /* Memorable Moments */
      .music-dashboard__moments {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .music-dashboard__moment {
        display: flex;
        align-items: flex-start;
        gap: var(--space-3);
        padding: var(--space-3);
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg);
      }

      .music-dashboard__moment-icon {
        font-size: var(--text-2xl);
        flex-shrink: 0;
      }

      .music-dashboard__moment-content {
        flex: 1;
      }

      .music-dashboard__moment-title {
        display: block;
        font-weight: var(--font-weight-semibold);
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin-bottom: var(--space-1);
      }

      .music-dashboard__moment-value {
        display: block;
        font-size: var(--text-base);
        color: var(--color-text-primary);
        font-weight: var(--font-weight-medium);
        margin-bottom: var(--space-1);
      }

      .music-dashboard__moment-note {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        font-style: italic;
      }

      /* Persona Stats */
      .music-dashboard__persona-stats {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }

      .music-dashboard__persona-stat {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: var(--space-2) var(--space-3);
        background: var(--color-background-secondary);
        border-radius: var(--radius-md);
      }

      .music-dashboard__persona-name {
        font-weight: var(--font-weight-semibold);
        font-size: var(--text-base);
        color: var(--color-text-primary);
      }

      .music-dashboard__persona-games {
        font-size: var(--text-sm);
        color: var(--color-text-muted);
      }
`;
}

export function getMusicInsightsStyles(): string {
  return [statsAndAffinitiesStyles(), milestonesAndMomentsStyles()].join('\n');
}
