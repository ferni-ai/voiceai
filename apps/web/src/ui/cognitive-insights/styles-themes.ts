/**
 * Cognitive Insights Dark Theme, Responsive & Reduced-Motion Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module cognitive-insights/styles-themes
 */

import { DURATION } from '../../config/animation-constants.js';
import type { CognitiveCssTokens } from './types.js';

export function getCognitiveThemesStyles(t: CognitiveCssTokens): string {
  return `      /* Dark Theme */
      [data-theme="midnight"] .cognitive-insights__backdrop {
        background: var(--backdrop-heavy);
      }

      [data-theme="midnight"] .cognitive-insights__card {
        background: var(--color-background-elevated);
        border-color: var(--color-border-medium);
      }

      [data-theme="midnight"] .cognitive-insights__score,
      [data-theme="midnight"] .cognitive-insights__patterns {
        background: var(--color-background-tertiary);
      }

      [data-theme="midnight"] .cognitive-insights__memory {
        background: var(--color-background-secondary);
        border-color: var(--color-border-subtle);
      }

      /* Dark Theme - Patterns */
      [data-theme="midnight"] .cognitive-insights__pattern {
        background: var(--color-background-secondary);
      }

      [data-theme="midnight"] .cognitive-insights__pattern--high {
        background: linear-gradient(90deg, var(--persona-tint), var(--color-background-secondary));
      }

      [data-theme="midnight"] .cognitive-insights__pattern-text {
        color: ${t.midnightTextPrimary};
      }

      [data-theme="midnight"] .cognitive-insights__patterns-intro,
      [data-theme="midnight"] .cognitive-insights__patterns-empty p {
        color: ${t.midnightTextSecondary};
      }

      [data-theme="midnight"] .cognitive-insights__pattern-confidence {
        color: ${t.midnightAccentSecondary};
      }

      [data-theme="midnight"] .cognitive-insights__pattern--medium .cognitive-insights__pattern-confidence {
        color: ${t.warningColor};
      }

      [data-theme="midnight"] .cognitive-insights__patterns-hint {
        color: ${t.midnightAccentSecondary};
      }

      /* Responsive */
      @media (max-width: 480px) {
        .cognitive-insights {
          padding: var(--space-4, 16px);
        }

        .cognitive-insights__card {
          max-height: 90vh;
          border-radius: var(--radius-xl, 1.25rem);
        }

        .cognitive-insights__header {
          padding: var(--space-4, 16px);
        }

        .cognitive-insights__content {
          padding: var(--space-4, 16px);
        }
      }

      /* Reduced Motion */
      @media (prefers-reduced-motion: reduce) {
        .cognitive-insights,
        .cognitive-insights__card,
        .cognitive-insights__memory {
          animation: none ${t.imp};
          transition: opacity ${DURATION.FAST}ms linear ${t.imp};
          transform: none ${t.imp};
        }
      }
    `;
}
