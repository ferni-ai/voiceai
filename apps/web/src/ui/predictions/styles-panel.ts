/**
 * Predictions Panel & Card Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module predictions/styles-panel
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { PredictionsCssTokens } from './types.js';

function panelPart1(t: PredictionsCssTokens): string {
  return `
      /* ========================================
         PREDICTIONS PANEL - CENTERED FLOATING MODAL
         Matches Menu/Engagement treatment
         ======================================== */

      .predictions-panel {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--ma-silence, 34px);
        opacity: 0;
        visibility: hidden;
        transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD},
                    visibility ${DURATION.NORMAL}ms ${EASING.STANDARD};
      }

      .predictions-panel--visible {
        opacity: 1;
        visibility: visible;
      }

      /* Backdrop */
      .predictions-panel__backdrop {
        position: absolute;
        inset: 0;
        background: ${t.backdropBg};
      }

      /* Card */
      .predictions-panel__card {
        position: relative;
        width: 100%;
        max-width: clamp(294px, 90vw, 420px);
        max-height: 80vh;
        background: ${t.cardBg};
        border: 1px solid ${t.cardBorder};
        border-radius: var(--radius-xl, 20px);
        box-shadow: ${t.cardShadow};
        display: flex;
        flex-direction: column;
        overflow: hidden;
        transform: translateY(20px) scale(0.95);
        opacity: 0;
        transition: transform ${DURATION.MODERATE}ms ${EASING.SPRING},
                    opacity ${DURATION.MODERATE}ms ${EASING.STANDARD};
      }

      .predictions-panel--visible .predictions-panel__card {
        transform: translateY(0) scale(1);
        opacity: 1;
      }

      /* Header */
      .predictions-panel__header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-5, 20px) var(--space-6, 24px);
        border-bottom: 1px solid var(--color-border-subtle);
        flex-shrink: 0;
      }

      .predictions-panel__title {
        font-family: var(--font-display);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
      }

      /* Content */
      .predictions-panel__content {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-5, 20px);
        display: flex;
        flex-direction: column;
        gap: var(--space-4, 16px);
      }

      /* Stats */
      .predictions-stats {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: var(--space-3, 12px);
        padding: var(--space-4, 16px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-xl, 1.25rem);
      }

      .predictions-stat {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
      }

      .predictions-stat__value {
        font-family: var(--font-display);
        font-size: var(--text-2xl, 1.5rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-text-primary);
        line-height: 1;
      }

      .predictions-stat__label {
        font-size: var(--text-2xs, 0.625rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-muted);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wide);
      }

      /* Narrative Enhancement */
      .predictions-narrative {
        grid-column: 1 / -1;
        text-align: center;
        font-family: var(--font-display);
        font-size: var(--text-base, 1rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-accent-text);
        padding-bottom: var(--space-2, 8px);
        border-bottom: 1px solid var(--color-border-subtle);
        margin-bottom: var(--space-2, 8px);
      }

      .predictions-deeper {
        grid-column: 1 / -1;
        text-align: center;
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
        font-style: italic;
        margin: 0;
        padding-top: var(--space-2, 8px);
        border-top: 1px solid var(--color-border-subtle);
      }
`;
}

function panelPart2(): string {
  return `
      /* Groups */
      .predictions-group {
        display: flex;
        flex-direction: column;
        gap: var(--space-3, 12px);
      }

      .predictions-group__title {
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-muted);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider, 0.05em);
        margin: 0;
      }

      .predictions-group__items {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      /* Cards */
      .prediction-card {
        display: flex;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px);
        background: var(--color-background-elevated);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-lg, 1rem);
        animation: predictionSlideIn ${DURATION.MODERATE}ms ${EASING.SPRING} forwards;
        opacity: 0;
        transform: translateY(8px);
      }

      @keyframes predictionSlideIn {
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }

      .prediction-card--accurate {
        border-left: 3px solid var(--color-semantic-success);
      }

      .prediction-card--close {
        border-left: 3px solid var(--color-semantic-warning);
      }

      .prediction-card--off {
        border-left: 3px solid var(--color-text-dimmed);
      }

      .prediction-card__icon {
        flex-shrink: 0;
        width: 40px;
        height: 40px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-background-tertiary);
        border-radius: var(--radius-lg, 1rem);
        color: var(--color-text-secondary);
      }

      .prediction-card__icon svg {
        width: 20px;
        height: 20px;
      }

      .prediction-card__content {
        flex: 1;
        min-width: 0;
      }

      .prediction-card__question {
        font-size: var(--text-sm);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-2, 8px) 0;
        line-height: var(--leading-snug);
      }

      .prediction-card__result,
      .prediction-card__pending {
        display: flex;
        gap: var(--space-3, 12px);
        font-size: var(--text-xs);
        margin-bottom: var(--space-1, 4px);
      }

      .prediction-card__predicted {
        color: var(--color-text-secondary);
      }

      .prediction-card__actual {
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
      }

      .prediction-card__waiting {
        color: var(--color-text-dimmed);
        font-style: italic;
      }

      .prediction-card__date {
        font-size: var(--text-2xs, 0.625rem);
        color: var(--color-text-dimmed);
      }
`;
}

export function getPredictionsPanelStyles(t: PredictionsCssTokens): string {
  return panelPart1(t) + panelPart2();
}
