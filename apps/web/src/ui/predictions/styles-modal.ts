/**
 * Predictions Resolution Modal Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module predictions/styles-modal
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { PredictionsCssTokens } from './types.js';

function modalPart1(t: PredictionsCssTokens): string {
  return `
      /* Resolve Button */
      .prediction-resolve-btn {
        padding: var(--space-1, 4px) var(--space-3, 12px);
        font-size: var(--text-xs);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-accent-text);
        background: var(--persona-tint, var(--color-accent-subtle));
        border: none;
        border-radius: var(--radius-md, 0.5rem);
        cursor: pointer;
        transition: background ${DURATION.FAST}ms ${EASING.STANDARD},
                    transform ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .prediction-resolve-btn:hover {
        background: ${t.personaPrimary};
        color: white;
        transform: translateY(-1px);
      }

      .prediction-resolve-btn:active {
        transform: translateY(0);
      }

      /* Resolution Modal */
      .prediction-resolution-modal {
        position: fixed;
        inset: 0;
        z-index: calc(var(--z-modal) + 10);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-4, 16px);
        opacity: 0;
        visibility: hidden;
        transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD},
                    visibility ${DURATION.NORMAL}ms ${EASING.STANDARD};
      }

      .prediction-resolution-modal--visible {
        opacity: 1;
        visibility: visible;
      }

      .prediction-resolution-modal__backdrop {
        position: absolute;
        inset: 0;
        background: ${t.backdropBg};
      }

      .prediction-resolution-modal__card {
        position: relative;
        width: 100%;
        max-width: min(360px, 100%);
        background: ${t.cardBg};
        border: 1px solid ${t.cardBorder};
        border-radius: var(--radius-xl, 20px);
        box-shadow: ${t.cardShadow};
        overflow: hidden;
        transform: scale(0.95);
        opacity: 0;
        transition: transform ${DURATION.MODERATE}ms ${EASING.SPRING},
                    opacity ${DURATION.MODERATE}ms ${EASING.STANDARD};
      }

      .prediction-resolution-modal--visible .prediction-resolution-modal__card {
        transform: scale(1);
        opacity: 1;
      }

      .prediction-resolution-modal__header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-4, 16px);
        border-bottom: 1px solid var(--color-border-subtle);
      }

      .prediction-resolution-modal__header h3 {
        font-family: var(--font-display);
        font-size: var(--text-lg);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
      }

      .prediction-resolution-modal__content {
        padding: var(--space-4, 16px);
        display: flex;
        flex-direction: column;
        gap: var(--space-3, 12px);
      }

      .prediction-resolution-modal__question {
        font-size: var(--text-sm);
        color: var(--color-text-primary);
        font-weight: var(--font-weight-medium, 500);
        margin: 0;
      }

      .prediction-resolution-modal__prediction {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0;
      }
`;
}

function modalPart2(t: PredictionsCssTokens): string {
  return `
      .prediction-resolution-modal__input-group {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      .prediction-resolution-modal__input-group label {
        font-size: var(--text-sm);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
      }

      .prediction-resolution-modal__input {
        padding: var(--space-3, 12px);
        font-size: var(--text-base);
        color: var(--color-text-primary);
        background: var(--color-background-secondary);
        border: 1px solid var(--color-border-medium);
        border-radius: var(--radius-md, 0.5rem);
        outline: none;
        transition: border-color ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .prediction-resolution-modal__input:focus {
        border-color: var(--color-accent-text);
      }

      .prediction-resolution-modal__input--error {
        border-color: var(--color-semantic-error);
        animation: shake ${DURATION.NORMAL}ms ${EASING.STANDARD};
      }

      @keyframes shake {
        0%, 100% { transform: translateX(0); }
        25% { transform: translateX(-4px); }
        75% { transform: translateX(4px); }
      }

      .prediction-resolution-modal__footer {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-2, 8px);
        padding: var(--space-4, 16px);
        border-top: 1px solid var(--color-border-subtle);
      }

      .prediction-resolution-modal__cancel {
        padding: var(--space-2, 8px) var(--space-4, 16px);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-secondary);
        background: transparent;
        border: 1px solid var(--color-border-medium);
        border-radius: var(--radius-md, 0.5rem);
        cursor: pointer;
        transition: background ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .prediction-resolution-modal__cancel:hover {
        background: var(--color-background-secondary);
      }

      .prediction-resolution-modal__submit {
        padding: var(--space-2, 8px) var(--space-4, 16px);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-medium, 500);
        color: white;
        background: ${t.personaPrimary};
        border: none;
        border-radius: var(--radius-md, 0.5rem);
        cursor: pointer;
        transition: opacity ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .prediction-resolution-modal__submit:hover {
        opacity: 0.9;
      }

      .prediction-resolution-modal__submit:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }
`;
}

export function getPredictionsModalStyles(t: PredictionsCssTokens): string {
  return modalPart1(t) + modalPart2(t);
}
