/**
 * Webhook Settings Shell Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module webhook-settings/styles-shell
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { WebhookCssTokens } from './types.js';

function shellPart1(t: WebhookCssTokens): string {
  return `
      .webhook-settings {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal-backdrop);
        background: var(--backdrop-heavy);
        opacity: 0;
        visibility: hidden;
        transition: opacity ${DURATION.SLOW}ms ${EASING.OUT_EXPO}, visibility ${DURATION.SLOW}ms;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-md);
      }

      .webhook-settings--visible {
        opacity: 1;
        visibility: visible;
      }

      .webhook-settings__content {
        background: var(--color-bg-primary);
        border-radius: var(--radius-lg);
        width: 100%;
        max-width: 500px;
        max-height: 80vh;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        transform: scale(0.95) translateY(20px);
        transition: transform ${DURATION.SLOW}ms ${EASING.OUT_EXPO};
      }

      .webhook-settings--visible .webhook-settings__content {
        transform: scale(1) translateY(0);
      }

      .webhook-settings__header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-md);
        border-bottom: 1px solid var(--color-border-subtle);
      }

      .webhook-settings__title {
        font-size: ${t.fsLg};
        font-weight: 600;
        color: var(--color-text-primary);
        margin: 0;
      }

      .webhook-settings__close {
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: none;
        border: none;
        border-radius: var(--radius-full);
        color: var(--color-text-secondary);
        cursor: pointer;
        transition: background ${DURATION.FAST}ms, color ${DURATION.FAST}ms;
      }

      .webhook-settings__close:hover,
      .webhook-settings__close:focus-visible {
        background: var(--color-bg-elevated);
        color: var(--color-text-primary);
      }

      .webhook-settings__close svg {
        width: 20px;
        height: 20px;
      }

      .webhook-settings__tabs {
        display: flex;
        border-bottom: 1px solid var(--color-border-subtle);
      }

      .webhook-settings__tab {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-xs);
        padding: var(--space-sm) var(--space-md);
        background: none;
        border: none;
        border-bottom: 2px solid transparent;
        color: var(--color-text-secondary);
        font-size: ${t.fsSm};
        cursor: pointer;
        transition: color ${DURATION.FAST}ms, border-color ${DURATION.FAST}ms;
      }

      .webhook-settings__tab:hover,
      .webhook-settings__tab:focus-visible {
        color: var(--color-text-primary);
      }

      .webhook-settings__tab.active {
        color: var(--color-accent-primary);
        border-bottom-color: var(--color-accent-primary);
      }

      .webhook-settings__tab svg {
        width: 16px;
        height: 16px;
      }

      .webhook-settings__body {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-md);
      }

      .webhook-settings__section-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: var(--space-md);
      }

      .webhook-settings__section-header h3 {
        font-size: ${t.fsBase};
        font-weight: 600;
        color: var(--color-text-primary);
        margin: 0;
      }
`;
}

function shellPart2(t: WebhookCssTokens): string {
  return `
      .webhook-settings__add-btn {
        display: flex;
        align-items: center;
        gap: var(--space-xs);
        padding: var(--space-xs) var(--space-sm);
        background: var(--color-accent-primary);
        border: none;
        border-radius: var(--radius-md);
        color: var(--color-text-on-accent);
        font-size: ${t.fsSm};
        cursor: pointer;
        transition: transform ${DURATION.FAST}ms, opacity ${DURATION.FAST}ms;
      }

      .webhook-settings__add-btn:hover,
      .webhook-settings__add-btn:focus-visible {
        opacity: 0.9;
      }

      .webhook-settings__add-btn:active {
        transform: scale(0.98);
      }

      .webhook-settings__add-btn svg {
        width: 16px;
        height: 16px;
      }

      .webhook-settings__list {
        display: flex;
        flex-direction: column;
        gap: var(--space-sm);
      }

      .webhook-settings__empty {
        text-align: center;
        padding: var(--space-lg);
        color: var(--color-text-muted);
        font-size: ${t.fsSm};
      }

      .webhook-settings__loading {
        text-align: center;
        padding: var(--space-lg);
        color: var(--color-text-secondary);
      }

      .webhook-settings__help {
        margin-top: var(--space-lg);
        padding: var(--space-md);
        background: var(--color-bg-secondary);
        border-radius: var(--radius-md);
      }

      .webhook-settings__help h4 {
        font-size: ${t.fsSm};
        font-weight: 600;
        color: var(--color-text-primary);
        margin: 0 0 var(--space-xs);
      }

      .webhook-settings__help p {
        font-size: ${t.fsXs};
        color: var(--color-text-secondary);
        margin: 0;
        line-height: 1.5;
      }

      .webhook-settings__new-token {
        margin-bottom: var(--space-md);
        padding: var(--space-md);
        background: ${t.newTokenBg};
        border-radius: var(--radius-md);
        border: 1px solid var(--color-semantic-success);
      }

      .webhook-settings__new-token p {
        font-size: ${t.fsSm};
        color: var(--color-text-primary);
        margin: 0 0 var(--space-sm);
      }

      .webhook-settings__token-display {
        display: flex;
        align-items: center;
        gap: var(--space-sm);
        padding: var(--space-sm);
        background: var(--color-bg-primary);
        border-radius: var(--radius-sm);
      }

      .webhook-settings__token-display code {
        flex: 1;
        font-family: var(--font-mono);
        font-size: ${t.fs2xs};
        word-break: break-all;
        color: var(--color-text-primary);
      }

      .webhook-settings__copy-btn {
        padding: var(--space-xs);
        background: none;
        border: none;
        border-radius: var(--radius-sm);
        color: var(--color-text-secondary);
        cursor: pointer;
        transition: color ${DURATION.FAST}ms;
      }

      .webhook-settings__copy-btn:hover,
      .webhook-settings__copy-btn:focus-visible {
        color: var(--color-text-primary);
      }

      .webhook-settings__copy-btn svg {
        width: 18px;
        height: 18px;
      }
`;
}

export function getWebhookShellStyles(t: WebhookCssTokens): string {
  return shellPart1(t) + shellPart2(t);
}
