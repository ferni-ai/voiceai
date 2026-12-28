/**
 * Insights View Theme, Responsive & Reduced-Motion Styles
 *
 * Verbatim dark theme, responsive breakpoint, and reduced-motion rules.
 *
 * @module insights-view/styles-themes
 */

import { DURATION } from '../../config/animation-constants.js';
import type { InsightsCssTokens } from './types.js';

export function getInsightsThemesStyles(t: InsightsCssTokens): string {
  return `
      /* ========================================
         DARK THEME
         ======================================== */

      [data-theme="midnight"] .insights-view__backdrop {
        background: var(--backdrop-heavy);
      }

      [data-theme="midnight"] .insights-view__card {
        background: var(--color-background-elevated);
        border-color: var(--color-border-medium);
      }

      [data-theme="midnight"] .insights-section--presence,
      [data-theme="midnight"] .insights-notice,
      [data-theme="midnight"] .insights-holding__item {
        background: var(--color-background-tertiary);
        border-color: var(--color-border-subtle);
      }

      /* Dark Theme - Empty State */
      [data-theme="midnight"] .insights-empty__glow {
        background: radial-gradient(
          circle,
          ${t.midnightGlow} 0%,
          transparent 70%
        );
      }

      [data-theme="midnight"] .insights-empty__icon-ring {
        background: linear-gradient(
          135deg,
          ${t.midnightGlow},
          ${t.midnightRingB}
        );
      }

      [data-theme="midnight"] .insights-empty__capability {
        background: ${t.midnightBgTertiary};
      }

      [data-theme="midnight"] .insights-empty__cap-icon--memory {
        background: linear-gradient(135deg, ${t.midnightMemoryA}, ${t.midnightMemoryB});
      }

      [data-theme="midnight"] .insights-empty__cap-icon--pattern {
        background: linear-gradient(135deg, ${t.midnightPatternA}, ${t.midnightPatternB});
      }

      [data-theme="midnight"] .insights-empty__cap-icon--growth {
        background: linear-gradient(135deg, ${t.midnightGrowthA}, ${t.midnightGrowthB});
      }

      [data-theme="midnight"] .insights-empty__cap-icon--concern {
        background: linear-gradient(135deg, ${t.midnightConcernA}, ${t.midnightConcernB});
      }

      [data-theme="midnight"] .insights-empty__invitation {
        background: ${t.midnightBgTertiary};
      }

      /* ========================================
         RESPONSIVE
         ======================================== */

      @media (max-width: 480px) {
        .insights-view {
          padding: var(--space-4, 16px);
        }

        .insights-view__card {
          max-height: 90vh;
          border-radius: var(--radius-xl, 1.25rem);
        }
      }

      /* ========================================
         REDUCED MOTION
         ======================================== */

      @media (prefers-reduced-motion: reduce) {
        .insights-view,
        .insights-view__card,
        .insights-section,
        .insights-notice {
          animation: none ${t.imp};
          transition: opacity ${DURATION.FAST}ms linear ${t.imp};
          transform: none ${t.imp};
        }

        .insights-view--visible .insights-view__card {
          transform: none ${t.imp};
        }
      }
    `;
}
