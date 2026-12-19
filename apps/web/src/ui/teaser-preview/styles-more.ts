/**
 * Your People, growth analytics, habits, responsive, and reduced-motion teaser styles.
 *
 * @module teaser-preview/styles-more
 */

import type { TeaserCssTokens } from './types.js';

function getPeopleAndAnalyticsStyles(t: TeaserCssTokens): string {
  return `
      /* ==================== YOUR PEOPLE TEASER ==================== */

      .teaser-people {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .teaser-person-card {
        display: flex;
        align-items: center;
        gap: var(--space-3);
        padding: var(--space-3);
        background: var(--color-background-subtle, ${t.cBgSubtle02});
        border-radius: var(--radius-md, 8px);
      }

      .teaser-person-card--faded {
        opacity: 0.5;
      }

      .teaser-person-avatar {
        width: 40px;
        height: 40px;
        border-radius: var(--radius-full, 9999px);
        background: var(--persona-primary, ${t.cPersonaPrimary});
        color: white;
        display: flex;
        align-items: center;
        justify-content: center;
        font-weight: 600;
        font-size: ${t.fs100};
        flex-shrink: 0;
      }

      .teaser-person-info {
        flex: 1;
        min-width: 0;
      }

      .teaser-person-name {
        font-size: ${t.fs090};
        font-weight: 600;
        color: var(--color-text-primary, ${t.cTextPrimary});
        display: block;
      }

      .teaser-person-relation {
        font-size: ${t.fs070};
        color: var(--color-text-muted, ${t.cTextMuted});
        display: block;
        margin: var(--space-1) 0;
      }

      .teaser-person-sentiment {
        font-size: ${t.fs070};
        padding: var(--space-1) var(--space-2);
        border-radius: var(--radius-sm, 4px);
        display: inline-block;
      }

      .teaser-person-sentiment--positive {
        background: ${t.cTint10};
        color: var(--color-accent-text);
      }

      .teaser-person-sentiment--mixed {
        background: ${t.cMixedBg};
        color: ${t.cMixedText};
      }

      .teaser-person-sentiment--check {
        background: ${t.cCheckBg};
        color: var(--color-peter, ${t.cPeter});
      }

      /* ==================== GROWTH ANALYTICS TEASER ==================== */

      .teaser-analytics {
        padding: var(--space-3);
        background: var(--color-background-subtle, ${t.cBgSubtle02});
        border-radius: var(--radius-md, 8px);
      }

      .teaser-analytics-chart {
        margin-bottom: var(--space-3);
      }

      .teaser-chart {
        width: 100%;
        height: 80px;
      }

      .teaser-chart-labels {
        display: flex;
        justify-content: space-between;
        font-size: ${t.fs065};
        color: var(--color-text-muted, ${t.cTextMuted});
        margin-top: var(--space-1);
      }

      .teaser-analytics-stats {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: var(--space-2);
      }

      .teaser-analytics-stat {
        text-align: center;
      }

      .teaser-analytics-stat-value {
        display: block;
        font-size: ${t.fs100};
        font-weight: 700;
        color: var(--color-accent-text);
      }

      .teaser-analytics-stat-label {
        font-size: ${t.fs065};
        color: var(--color-text-muted, ${t.cTextMuted});
      }
`;
}

function getHabitsAndMediaStyles(t: TeaserCssTokens): string {
  return `
      /* ==================== HABITS TEASER ==================== */

      .teaser-habits {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .teaser-habit-card {
        padding: var(--space-3);
        background: var(--color-background-subtle, ${t.cBgSubtle02});
        border-radius: var(--radius-md, 8px);
      }

      .teaser-habit-card--at-risk {
        border-left: 3px solid var(--color-jordan, ${t.cJordan});
      }

      .teaser-habit-info {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: var(--space-2);
      }

      .teaser-habit-name {
        font-size: ${t.fs085};
        font-weight: 500;
        color: var(--color-text-primary, ${t.cTextPrimary});
      }

      .teaser-habit-streak {
        font-size: ${t.fs070};
        color: var(--color-text-muted, ${t.cTextMuted});
      }

      .teaser-habit-calendar {
        display: flex;
        gap: var(--space-1);
      }

      .teaser-habit-day {
        width: 20px;
        height: 20px;
        border-radius: var(--radius-sm, 4px);
        background: var(--color-border, ${t.cBorder10});
      }

      .teaser-habit-day--done {
        background: var(--persona-primary, ${t.cPersonaPrimary});
      }

      /* ==================== RESPONSIVE ==================== */

      @media (max-width: 480px) {
        .teaser-trust-stats {
          grid-template-columns: repeat(2, 1fr);
        }

        .teaser-analytics-stats {
          grid-template-columns: repeat(2, 1fr);
        }

        .teaser-trust-stat:last-child {
          grid-column: 1 / -1;
        }
      }

      /* ==================== REDUCED MOTION ==================== */

      @media (prefers-reduced-motion: reduce) {
        .teaser-preview,
        .teaser-pattern-card,
        .teaser-memory-card,
        .teaser-person-card,
        .teaser-habit-card,
        .teaser-team-insight {
          transition: ${t.reducedTransition};
        }
      }
    `;
}

export function getTeaserMoreStyles(t: TeaserCssTokens): string {
  return `${getPeopleAndAnalyticsStyles(t)}${getHabitsAndMediaStyles(t)}`;
}
