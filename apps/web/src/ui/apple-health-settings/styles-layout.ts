/**
 * Modal shell, header, not-connected, and status bar styles for Apple Health Settings UI.
 *
 * @module ui/apple-health-settings/styles-layout
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { AppleHealthCssTokens } from './types.js';

function getModalAndHeaderStyles(t: AppleHealthCssTokens): string {
  return `
    .apple-health-settings {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      visibility: hidden;
      transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD}, visibility ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }

    .apple-health-settings--visible {
      opacity: 1;
      visibility: visible;
    }

    .apple-health-settings__backdrop {
      position: absolute;
      inset: 0;
      background: var(--backdrop-modal, ${t.cBackdrop});
    }

    .apple-health-settings__panel {
      position: relative;
      width: 90%;
      max-width: 420px;
      max-height: 85vh;
      background: ${t.cBgElevated};
      border-radius: var(--radius-xl, 1rem);
      box-shadow: var(--shadow-2xl);
      display: flex;
      flex-direction: column;
      transform: scale(0.95);
      transition: transform ${DURATION.MODERATE}ms ${EASING.EXPO_OUT};
      overflow: hidden;
    }

    .apple-health-settings--visible .apple-health-settings__panel {
      transform: scale(1);
    }

    .apple-health-settings__header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--space-5, 20px) var(--space-6, 24px);
      border-bottom: 1px solid var(--color-border-subtle, ${t.cBorder08});
    }

    .apple-health-settings__title {
      display: flex;
      align-items: center;
      gap: var(--space-3, 12px);
    }

    .apple-health-settings__title-icon {
      width: 40px;
      height: 40px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, ${t.cBrandPrimary}, ${t.cBrandSecondary});
      border-radius: var(--radius-lg, 0.75rem);
      color: white;
    }

    .apple-health-settings__title-icon svg {
      width: 20px;
      height: 20px;
    }

    .apple-health-settings__title h2 {
      font-family: var(--font-display);
      font-size: var(--text-lg, 1.125rem);
      font-weight: var(--font-weight-semibold, 600);
      color: ${t.cTextPrimary};
      margin: 0;
    }

    .apple-health-settings__close {
      width: 36px;
      height: 36px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${t.cBgTertiary};
      border: none;
      border-radius: var(--radius-full);
      color: var(--color-text-secondary);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
    }

    .apple-health-settings__close:hover {
      background: var(--color-background-secondary);
      color: var(--color-text-primary);
    }

    .apple-health-settings__close:focus-visible {
      outline: 2px solid var(--color-accent-primary);
      outline-offset: 2px;
    }

    .apple-health-settings__close svg {
      width: 18px;
      height: 18px;
    }

    .apple-health-settings__content {
      flex: 1;
      overflow-y: auto;
      padding: var(--space-6, 24px);
    }`;
}

function getNotConnectedAndStatusStyles(t: AppleHealthCssTokens): string {
  return `

    /* Not connected state */
    .apple-health-settings__not-connected {
      text-align: center;
      padding: var(--space-8, 32px) var(--space-4, 16px);
    }

    .apple-health-settings__not-connected-icon {
      width: 80px;
      height: 80px;
      margin: 0 auto var(--space-6, 24px);
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, ${t.cBrandPrimary20}, ${t.cBrandSecondary20});
      border-radius: var(--radius-full);
      color: ${t.cBrandPrimary};
    }

    .apple-health-settings__not-connected-icon svg {
      width: 40px;
      height: 40px;
    }

    .apple-health-settings__not-connected h3 {
      font-family: var(--font-display);
      font-size: var(--text-xl, 1.25rem);
      font-weight: var(--font-weight-semibold, 600);
      color: var(--color-text-primary);
      margin: 0 0 var(--space-2, 8px);
    }

    .apple-health-settings__not-connected p {
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
      margin: 0 0 var(--space-6, 24px);
      line-height: 1.5;
    }

    .apple-health-settings__instructions {
      background: ${t.cBgSecondary};
      border-radius: var(--radius-lg);
      padding: var(--space-4, 16px);
      text-align: left;
    }

    .apple-health-settings__instructions h4 {
      font-size: var(--text-sm);
      font-weight: var(--font-weight-semibold, 600);
      color: var(--color-text-primary);
      margin: 0 0 var(--space-3, 12px);
    }

    .apple-health-settings__instructions ol {
      margin: 0;
      padding-left: var(--space-5, 20px);
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
    }

    .apple-health-settings__instructions li {
      margin-bottom: var(--space-2, 8px);
    }

    .apple-health-settings__instructions li:last-child {
      margin-bottom: 0;
    }

    /* Connection status */
    .apple-health-settings__status {
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: ${t.cBgSecondary};
      border-radius: var(--radius-lg);
      padding: var(--space-4, 16px);
      margin-bottom: var(--space-6, 24px);
    }

    .apple-health-settings__status-info {
      display: flex;
      align-items: center;
      gap: var(--space-3, 12px);
    }

    .apple-health-settings__status-icon {
      width: 36px;
      height: 36px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, ${t.cBrandPrimary30}, ${t.cBrandSecondary30});
      border-radius: var(--radius-md);
      color: ${t.cBrandPrimary};
    }

    .apple-health-settings__status-icon svg {
      width: 18px;
      height: 18px;
    }

    .apple-health-settings__status-text {
      display: flex;
      flex-direction: column;
    }

    .apple-health-settings__device-name {
      font-size: var(--text-sm);
      font-weight: var(--font-weight-medium, 500);
      color: var(--color-text-primary);
    }

    .apple-health-settings__last-sync {
      font-size: var(--text-xs);
      color: var(--color-text-secondary);
    }`;
}

export function getAppleHealthLayoutStyles(t: AppleHealthCssTokens): string {
  return `${getModalAndHeaderStyles(t)}${getNotConnectedAndStatusStyles(t)}`;
}
