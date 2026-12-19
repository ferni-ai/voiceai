/**
 * Weather, ritual streak, weather trend, and stats styles for Engagement UI.
 *
 * @module ui/engagement/styles-sections
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { EngagementCssTokens } from './types.js';

function getWeatherStyles(): string {
  return `

      /* Weather Section */
      .engagement-weather {
        display: flex;
        align-items: center;
        gap: var(--space-4, 16px);
      }

      .engagement-weather__icon {
        width: 56px;
        height: 56px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-background-tertiary);
        border-radius: var(--radius-xl, 1.25rem);
        color: var(--color-text-secondary);
      }

      .engagement-weather__icon svg {
        width: 32px;
        height: 32px;
      }

      /* Energy colors */
      .energy-high .engagement-weather__icon {
        color: var(--color-semantic-success);
        background: var(--color-semantic-success-glow);
      }

      .energy-medium .engagement-weather__icon {
        color: var(--color-accent-text);
        background: var(--persona-tint, var(--color-accent-subtle));
      }

      .energy-low .engagement-weather__icon {
        color: var(--color-text-dimmed);
        background: var(--color-background-tertiary);
      }

      .engagement-weather__info {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .engagement-weather__label {
        font-family: var(--font-body);
        font-size: var(--text-base);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
      }

      .engagement-weather__energy {
        font-size: var(--text-sm);
        color: var(--color-text-muted);
      }

      .engagement-weather__encouragement {
        margin: var(--space-3, 12px) 0 0 0;
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        font-style: italic;
        line-height: var(--leading-relaxed);
      }

      .engagement-weather__note {
        margin-top: var(--space-3, 12px);
        padding-top: var(--space-3, 12px);
        border-top: 1px solid var(--color-border-subtle);
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
      }`;
}

function getStreakStyles(): string {
  return `

      /* Streaks */
      .engagement-streaks {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      .engagement-streaks__empty {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        text-align: center;
        padding: var(--space-4, 16px) 0;
        line-height: var(--leading-relaxed);
      }

      .engagement-streaks__cta {
        color: var(--color-accent-text);
        font-weight: var(--font-weight-medium, 500);
      }

      .engagement-streak {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
        padding: var(--space-3, 12px);
        border-radius: var(--radius-lg, 1rem);
        background: var(--color-background-elevated);
        border: 1px solid var(--color-border-subtle);
      }

      .engagement-streak--due {
        background: var(--persona-tint, var(--color-accent-subtle));
        border-left: 3px solid var(--persona-primary, var(--color-accent-primary));
      }

      .engagement-streak__header {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }

      .engagement-streak__name {
        font-size: var(--text-sm);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
      }

      .engagement-streak__best {
        font-size: var(--text-2xs, 0.625rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-semantic-success);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider);
      }

      .engagement-streak__body {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }

      .engagement-streak__count {
        font-size: var(--text-sm);
        color: var(--color-text-muted);
      }

      .engagement-streak__milestone {
        font-size: var(--text-xs);
        color: var(--color-text-secondary);
        font-style: italic;
        margin: 0;
        padding-top: var(--space-2, 8px);
        border-top: 1px solid var(--color-border-subtle);
      }`;
}

function getTrendAndStatsStyles(t: EngagementCssTokens): string {
  return `

      /* Weather Trend */
      .engagement-card--trend {
        background: var(--color-background-secondary);
      }

      .engagement-trend-hint {
        font-size: var(--text-2xs, 0.625rem);
        color: var(--color-text-dimmed);
        text-transform: none;
        letter-spacing: normal;
      }

      .weather-trend {
        position: relative;
        height: 90px;
        margin-top: var(--space-2, 8px);
      }

      .weather-trend__line {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 60px;
        top: 10px;
      }

      .weather-trend__points {
        display: flex;
        justify-content: space-between;
        align-items: flex-end;
        height: 100%;
        padding: 0 var(--space-1, 4px);
      }

      .weather-trend__point {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-1, 4px);
        position: relative;
        animation: weatherPointFadeIn ${DURATION.MODERATE}ms ${EASING.SPRING} forwards;
        animation-delay: ${t.trendPointDelay};
        opacity: 0;
        transform: translateY(8px);
        margin-bottom: var(--bottom, 0);
      }

      @keyframes weatherPointFadeIn {
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }

      .weather-trend__icon {
        width: 28px;
        height: 28px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-background-elevated);
        border-radius: var(--radius-full);
        box-shadow: var(--shadow-sm);
        color: var(--color-accent-text);
        transition: transform ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .weather-trend__icon svg {
        width: 14px;
        height: 14px;
      }

      .weather-trend__point:hover .weather-trend__icon {
        transform: scale(1.15);
      }

      .weather-trend__day {
        font-size: var(--text-2xs, 0.625rem);
        color: var(--color-text-dimmed);
        font-weight: var(--font-weight-medium, 500);
      }

      /* Stats */
      .engagement-stats {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: var(--space-3, 12px);
      }

      .engagement-stat {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
        padding: var(--space-3, 12px);
        background: var(--color-background-elevated);
        border-radius: var(--radius-lg, 1rem);
      }

      .engagement-stat__value {
        font-family: var(--font-display);
        font-size: var(--text-2xl, 1.5rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-text-primary);
        line-height: 1;
      }

      .engagement-stat__label {
        font-size: var(--text-2xs, 0.625rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-muted);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wide);
        text-align: center;
      }`;
}

export function getEngagementSectionsStyles(t: EngagementCssTokens): string {
  return `${getWeatherStyles()}${getStreakStyles()}${getTrendAndStatsStyles(t)}`;
}
