/**
 * Notification Settings Core Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module notification-settings/styles-core
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { NotificationCssTokens } from './types.js';

function part1(t: NotificationCssTokens): string {
  return `
      .notif-settings {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--ma-rest, 21px);
        background: ${t.cModalBackdrop};
        opacity: 0;
        visibility: hidden;
        transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD}, visibility ${DURATION.SLOW}ms;
      }

      .notif-settings--visible { opacity: 1; visibility: visible; }

      .notif-settings__card {
        width: 100%;
        max-width: clamp(360px, 90vw, 520px);
        max-height: 85vh;
        background: ${t.cBgCard};
        border: 1px solid ${t.cBorderSubtle08};
        border-radius: var(--radius-xl, 20px);
        box-shadow: ${t.sCard};
        display: flex;
        flex-direction: column;
        overflow: hidden;
        transform: scale(0.95);
        transition: transform ${DURATION.SLOW}ms ${EASING.SPRING};
      }

      .notif-settings--visible .notif-settings__card { transform: scale(1); }

      .notif-settings__header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-5, 20px) var(--space-6, 24px);
        border-bottom: 1px solid ${t.cBorderSubtle05};
      }

      .notif-settings__header h2 {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-semibold, 600);
        color: ${t.cTextPrimary};
        margin: 0;
      }

      .notif-settings__close {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 34px;
        height: 34px;
        padding: 0;
        background: ${t.cBgTertiary};
        border: none;
        border-radius: var(--radius-full, 9999px);
        color: ${t.cTextSecondary};
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .notif-settings__close:hover { background: ${t.cBgSecondary}; color: ${t.cTextPrimary}; }
      .notif-settings__close svg { width: 16px; height: 16px; }

      /* Tabs */
      .notif-settings__tabs {
        display: flex;
        gap: var(--space-2, 8px);
        padding: var(--space-3, 12px) var(--space-6, 24px);
        border-bottom: 1px solid ${t.cBorderSubtle05};
      }

      .notif-settings__tab {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        padding: var(--space-3, 12px) var(--space-4, 16px);
        background: transparent;
        border: none;
        border-radius: var(--radius-lg, 12px);
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: ${t.cTextSecondary};
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .notif-settings__tab svg {
        width: 18px;
        height: 18px;
      }`;
}

function part2(t: NotificationCssTokens): string {
  return `      .notif-settings__tab:hover { background: ${t.cBgSecondary}; }

${t.activeTabRule}

      .notif-settings__tab--active:hover { background: ${t.cPersonaSecondary}; }

      .notif-settings__content {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-4, 16px) var(--space-6, 24px);
      }

      .notif-settings__group {
        margin-bottom: var(--space-6, 24px);
      }

      .notif-settings__group:last-child { margin-bottom: 0; }

      .notif-settings__group h3 {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: ${t.cTextPrimary};
        margin: 0 0 var(--space-2, 8px) 0;
      }

      .notif-settings__group-desc {
        font-family: var(--font-body);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        margin: 0 0 var(--space-3) 0;
      }

      .notif-settings__group--disabled {
        opacity: 0.5;
        pointer-events: none;
      }

      .notif-settings__row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-3, 12px) 0;
        border-bottom: 1px solid ${t.cBorderSubtle05};
      }

      .notif-settings__row:last-child { border-bottom: none; }

      .notif-settings__row--main {
        padding: var(--space-4, 16px);
        background: ${t.cBgSecondary};
        border-radius: var(--radius-lg, 0.75rem);
        border-bottom: none;
        margin-bottom: var(--space-3, 12px);
      }

      .notif-settings__row-text { flex: 1; }

      .notif-settings__label {
        display: block;
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: ${t.cTextPrimary};
      }

      .notif-settings__desc {
        display: block;
        font-family: var(--font-body);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        margin-top: var(--space-1);
      }`;
}

export function getNotificationCoreStyles(t: NotificationCssTokens): string {
  return `${part1(t)}\n\n${part2(t)}`;
}
