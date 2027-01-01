/**
 * Midnight dark-theme, responsive, and reduced-motion styles for Engagement UI.
 *
 * @module ui/engagement/styles-themes
 */

import { DURATION } from '../../config/animation-constants.js';
import type { EngagementCssTokens } from './types.js';

export function getEngagementThemeStyles(t: EngagementCssTokens): string {
  return `

      /* Dark Theme */
      [data-theme="midnight"] .engagement-panel__backdrop {
        background: var(--backdrop-heavy);
      }

      [data-theme="midnight"] .engagement-panel__card {
        background: var(--color-background-elevated);
        border-color: var(--color-border-medium);
      }

      [data-theme="midnight"] .engagement-card {
        background: var(--color-background-tertiary);
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .engagement-streak {
        background: var(--color-background-secondary);
      }

      [data-theme="midnight"] .engagement-stat {
        background: var(--color-background-secondary);
      }

      /* Dark Theme Text - WCAG AA Compliant */
      [data-theme="midnight"] .engagement-card__title,
      [data-theme="midnight"] .engagement-streaks__title,
      [data-theme="midnight"] .engagement-streak__title,
      [data-theme="midnight"] .engagement-stat__value {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .engagement-card__value,
      [data-theme="midnight"] .engagement-card__description,
      [data-theme="midnight"] .engagement-weather__description,
      [data-theme="midnight"] .engagement-streaks__content,
      [data-theme="midnight"] .engagement-streaks__empty,
      [data-theme="midnight"] .engagement-streak__milestone {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .engagement-card__label,
      [data-theme="midnight"] .engagement-weather__energy,
      [data-theme="midnight"] .engagement-streak__count,
      [data-theme="midnight"] .engagement-stat__label {
        color: var(--color-text-muted);
      }

      /* Responsive */
      @media (max-width: 480px) {
        .engagement-panel {
          padding: var(--space-4, 16px);
        }

        .engagement-panel__card {
          max-height: 90vh;
          border-radius: var(--radius-xl, 1.25rem);
        }

        .engagement-stats {
          grid-template-columns: repeat(3, 1fr);
        }
      }

      /* Reduced Motion */
      @media (prefers-reduced-motion: reduce) {
        .engagement-panel,
        .engagement-panel__card,
        .engagement-card {
          animation: none ${t.imp};
          transition: opacity ${DURATION.FAST}ms linear ${t.imp};
          transform: none ${t.imp};
        }
      }
    `;
}
