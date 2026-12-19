/**
 * Webhook Settings Card & Motion Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module webhook-settings/styles-cards
 */

import { DURATION } from '../../config/animation-constants.js';
import type { WebhookCssTokens } from './types.js';

function cardsPart1(t: WebhookCssTokens): string {
  return `
      .webhook-card {
        background: var(--color-bg-secondary);
        border-radius: var(--radius-md);
        padding: var(--space-md);
        transition: opacity ${DURATION.FAST}ms;
      }

      .webhook-card--disabled {
        opacity: 0.6;
      }

      .webhook-card__header {
        display: flex;
        align-items: center;
        gap: var(--space-sm);
        margin-bottom: var(--space-sm);
      }

      .webhook-card__icon {
        width: 36px;
        height: 36px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-bg-primary);
        border-radius: var(--radius-md);
        color: var(--color-accent-primary);
      }

      .webhook-card__icon svg {
        width: 20px;
        height: 20px;
      }

      .webhook-card__info {
        flex: 1;
        min-width: 0;
      }

      .webhook-card__name {
        display: block;
        font-weight: 500;
        color: var(--color-text-primary);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .webhook-card__triggers {
        display: block;
        font-size: ${t.fs2xs};
        color: var(--color-text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .webhook-card__toggle {
        position: relative;
        width: 44px;
        height: 24px;
        cursor: pointer;
      }

      .webhook-card__toggle input {
        opacity: 0;
        width: 0;
        height: 0;
      }

      .webhook-card__toggle-slider {
        position: absolute;
        inset: 0;
        background: var(--color-bg-tertiary);
        border-radius: var(--radius-full);
        transition: background ${DURATION.FAST}ms;
      }

      .webhook-card__toggle-slider::before {
        content: '';
        position: absolute;
        top: 2px;
        left: 2px;
        width: 20px;
        height: 20px;
        background: white;
        border-radius: var(--radius-full);
        transition: transform ${DURATION.FAST}ms;
      }

      .webhook-card__toggle input:checked + .webhook-card__toggle-slider {
        background: var(--color-accent-primary);
      }

      .webhook-card__toggle input:checked + .webhook-card__toggle-slider::before {
        transform: translateX(20px);
      }

      .webhook-card__footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .webhook-card__stats {
        font-size: ${t.fs2xs};
        color: var(--color-text-muted);
      }

      .webhook-card__actions {
        display: flex;
        gap: var(--space-xs);
      }

      .webhook-card__btn {
        width: 28px;
        height: 28px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: none;
        border: none;
        border-radius: var(--radius-sm);
        color: var(--color-text-secondary);
        cursor: pointer;
        transition: background ${DURATION.FAST}ms, color ${DURATION.FAST}ms;
      }

      .webhook-card__btn:hover,
      .webhook-card__btn:focus-visible {
        background: var(--color-bg-primary);
        color: var(--color-text-primary);
      }

      .webhook-card__btn--danger:hover,
      .webhook-card__btn--danger:focus-visible {
        color: var(--color-semantic-error);
      }

      .webhook-card__btn svg {
        width: 16px;
        height: 16px;
      }
`;
}

function cardsPart2(t: WebhookCssTokens): string {
  return `
      .token-card {
        background: var(--color-bg-secondary);
        border-radius: var(--radius-md);
        padding: var(--space-md);
      }

      .token-card__header {
        display: flex;
        align-items: center;
        gap: var(--space-sm);
        margin-bottom: var(--space-sm);
      }

      .token-card__icon {
        width: 36px;
        height: 36px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-bg-primary);
        border-radius: var(--radius-md);
        color: var(--color-text-secondary);
      }

      .token-card__icon svg {
        width: 20px;
        height: 20px;
      }

      .token-card__info {
        flex: 1;
        min-width: 0;
      }

      .token-card__name {
        display: block;
        font-weight: 500;
        color: var(--color-text-primary);
      }

      .token-card__preview {
        display: block;
        font-size: ${t.fs2xs};
        font-family: var(--font-mono);
        color: var(--color-text-muted);
      }

      .token-card__footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .token-card__stats {
        font-size: ${t.fs2xs};
        color: var(--color-text-muted);
      }

      .token-card__btn {
        width: 28px;
        height: 28px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: none;
        border: none;
        border-radius: var(--radius-sm);
        color: var(--color-text-secondary);
        cursor: pointer;
        transition: background ${DURATION.FAST}ms, color ${DURATION.FAST}ms;
      }

      .token-card__btn:hover,
      .token-card__btn:focus-visible {
        background: var(--color-bg-primary);
        color: var(--color-text-primary);
      }

      .token-card__btn--danger:hover,
      .token-card__btn--danger:focus-visible {
        color: var(--color-semantic-error);
      }

      .token-card__btn svg {
        width: 16px;
        height: 16px;
      }

      @media (prefers-reduced-motion: reduce) {
        .webhook-settings,
        .webhook-settings__content,
        .webhook-card,
        .webhook-card__toggle-slider,
        .webhook-card__toggle-slider::before {
          transition: none;
        }
      }
    `;
}

export function getWebhookCardStyles(t: WebhookCssTokens): string {
  return cardsPart1(t) + cardsPart2(t);
}
