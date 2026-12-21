/**
 * Predictions Empty State, Dark Theme & Responsive Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module predictions/styles-empty
 */

import { DURATION } from '../../config/animation-constants.js';
import type { PredictionsCssTokens } from './types.js';

export function getPredictionsEmptyStyles(t: PredictionsCssTokens): string {
  return `
      /* ========================================
         EMPTY STATE
         ======================================== */

      .predictions-empty {
        display: flex;
        flex-direction: column;
        gap: var(--space-4, 16px);
        padding: var(--space-2, 8px);
      }

      /* Hero Section */
      .predictions-empty__hero {
        text-align: center;
        padding: var(--space-4, 16px) var(--space-2, 8px);
      }

      .predictions-empty__icon {
        width: 56px;
        height: 56px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: linear-gradient(
          135deg,
          ${t.emptyTintStart},
          ${t.emptyTintEnd}
        );
        border-radius: var(--radius-full);
        margin: 0 auto var(--space-3, 12px);
        color: var(--color-accent-text);
        animation: iconFloat ${t.floatDuration} ease-in-out infinite;
      }

      @keyframes iconFloat {
        0%, 100% { transform: translateY(0); }
        50% { transform: translateY(-4px); }
      }

      .predictions-empty__icon svg {
        width: 28px;
        height: 28px;
      }

      .predictions-empty__title {
        font-family: var(--font-display);
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-1, 4px) 0;
      }

      .predictions-empty__subtitle {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
        margin: 0;
        line-height: var(--leading-relaxed, 1.6);
      }

      /* CTA Section */
      .predictions-empty__cta {
        text-align: center;
        padding-top: var(--space-3, 12px);
        border-top: 1px solid ${t.emptyCtaBorder};
      }

      .predictions-empty__cta-text {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-3, 12px) 0;
        line-height: var(--leading-relaxed, 1.6);
      }

      /* Dark Theme */
      [data-theme="midnight"] .predictions-panel__backdrop {
        background: var(--backdrop-heavy);
      }

      [data-theme="midnight"] .predictions-panel__card {
        background: var(--color-background-elevated);
        border-color: var(--color-border-medium);
      }

      [data-theme="midnight"] .predictions-stats {
        background: var(--color-background-tertiary);
      }

      [data-theme="midnight"] .prediction-card {
        background: var(--color-background-secondary);
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .prediction-card__icon {
        background: var(--color-background-tertiary);
      }

      /* Dark Theme - Empty State */
      [data-theme="midnight"] .predictions-empty__icon {
        background: linear-gradient(
          135deg,
          ${t.midnightTintStart},
          ${t.midnightTintEnd}
        );
      }

      /* Responsive */
      @media (max-width: 480px) {
        .predictions-panel {
          padding: var(--space-4, 16px);
        }

        .predictions-panel__card {
          max-height: 90vh;
          border-radius: var(--radius-xl, 1.25rem);
        }

        .predictions-panel__header {
          padding: var(--space-4, 16px);
        }
      }

      /* Reduced Motion */
      @media (prefers-reduced-motion: reduce) {
        .predictions-panel,
        .predictions-panel__card,
        .prediction-card {
          animation: none ${t.imp};
          transition: opacity ${DURATION.FAST}ms linear ${t.imp};
          transform: none ${t.imp};
        }
      }
    `;
}
