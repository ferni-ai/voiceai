/**
 * Notification Settings Dialog, Midnight & Responsive Styles
 *
 * Verbatim CSS for the reschedule dialog, midnight dark theme overrides,
 * reduced motion, and mobile viewport adjustments.
 *
 * @module notification-settings/styles-dialog-midnight
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { NotificationCssTokens } from './types.js';

function part1(t: NotificationCssTokens): string {
  return `      /* Reschedule dialog */
      .notif-settings__dialog-overlay {
        position: fixed;
        inset: 0;
        z-index: calc(var(--z-modal) + 10);
        display: flex;
        align-items: center;
        justify-content: center;
        background: ${t.cDialogBackdrop};
        opacity: 0;
        transition: opacity ${DURATION.NORMAL}ms;
      }

      .notif-settings__dialog-overlay--visible { opacity: 1; }

      .notif-settings__dialog {
        width: 90%;
        max-width: 320px;
        background: var(--color-background-elevated);
        border-radius: var(--radius-xl);
        padding: var(--space-6, 24px);
        box-shadow: var(--shadow-2xl);
        transform: scale(0.95);
        transition: transform ${DURATION.NORMAL}ms ${EASING.SPRING};
      }

      .notif-settings__dialog-overlay--visible .notif-settings__dialog {
        transform: scale(1);
      }

      .notif-settings__dialog h3 {
        font-family: var(--font-display);
        font-size: var(--text-base);
        font-weight: var(--font-weight-semibold);
        text-align: center;
        margin: 0 0 var(--space-4, 16px);
      }

      .notif-settings__dialog-options {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      .notif-settings__dialog-option {
        padding: var(--space-3, 12px) var(--space-4, 16px);
        background: var(--color-background-secondary);
        border: none;
        border-radius: var(--radius-md);
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-primary);
        cursor: pointer;
        text-align: left;
        transition: background ${DURATION.FAST}ms;
      }

      .notif-settings__dialog-option:hover {
        background: var(--color-background-tertiary);
      }

      .notif-settings__dialog-cancel {
        width: 100%;
        margin-top: var(--space-4, 16px);
        padding: var(--space-2, 8px);
        background: none;
        border: none;
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-muted);
        cursor: pointer;
      }`;
}

function part2(t: NotificationCssTokens): string {
  return `      /* Dark theme */
      [data-theme="midnight"] .notif-settings { background: var(--backdrop-page); }
      [data-theme="midnight"] .notif-settings__card { background: ${t.cBgDarkElevated}; }
      [data-theme="midnight"] .notif-settings__header h2,
      [data-theme="midnight"] .notif-settings__group h3,
      [data-theme="midnight"] .notif-settings__label { color: ${t.cTextDarkPrimary}; }
      [data-theme="midnight"] .notif-settings__row--main,
      [data-theme="midnight"] .notif-settings__upcoming-item { background: ${t.cBgDarkSecondary}; }
      [data-theme="midnight"] .notif-settings__toggle-track { background: ${t.cBgDarkTertiary}; }
      [data-theme="midnight"] .notif-settings__time-field input { background: ${t.cBgDarkSecondary}; color: ${t.cTextDarkPrimary}; }
      [data-theme="midnight"] .notif-settings__close { background: ${t.cBgDarkTertiary}; color: ${t.cTextDarkSecondary}; }
${t.midnightTabRule}
      [data-theme="midnight"] .notif-settings__tab:hover { background: ${t.cBgDarkSecondary}; }
      [data-theme="midnight"] .notif-settings__empty-tip { background: ${t.cBgDarkSecondary}; }
      [data-theme="midnight"] .notif-settings__upcoming-btn { background: ${t.cBgDarkTertiary}; }
      [data-theme="midnight"] .notif-settings__dialog { background: ${t.cBgDarkElevated}; }
      [data-theme="midnight"] .notif-settings__dialog-option { background: ${t.cBgDarkSecondary}; color: ${t.cTextDarkPrimary}; }

      /* Dark theme - New Better Than Human elements */
      [data-theme="midnight"] .notif-settings__hero-icon {
        background: linear-gradient(135deg, ${t.cPersonaTintDark20}, ${t.cPersonaTintDark08});
        color: var(--color-accent-text);
      }
      [data-theme="midnight"] .notif-settings__hero-title,
      [data-theme="midnight"] .notif-settings__empty-title,
      [data-theme="midnight"] .notif-settings__capability-name { color: ${t.cTextDarkPrimary}; }
      [data-theme="midnight"] .notif-settings__hero-desc,
      [data-theme="midnight"] .notif-settings__empty-subtitle,
      [data-theme="midnight"] .notif-settings__empty-cta-text { color: ${t.cTextDarkSecondary}; }
      [data-theme="midnight"] .notif-settings__section-badge {
        background: linear-gradient(135deg, ${t.cPersonaTintDark25}, ${t.cPersonaTintDark10});
        color: var(--color-accent-text);
      }
      [data-theme="midnight"] .notif-settings__capability-icon {
        background: ${t.cBgDarkTertiary};
      }
      [data-theme="midnight"] .notif-settings__capability-icon--guardian { color: var(--color-accent-text); }
      [data-theme="midnight"] .notif-settings__capability-icon--ritual { color: ${t.cDarkRitual}; }
      [data-theme="midnight"] .notif-settings__capability-icon--streak { color: ${t.cDarkStreak}; }
      [data-theme="midnight"] .notif-settings__capability-icon--prediction { color: ${t.cDarkPred}; }
      [data-theme="midnight"] .notif-settings__capability-icon--team { color: ${t.cDarkTeam}; }
      [data-theme="midnight"] .notif-settings__row-icon {
        background: ${t.cBgDarkTertiary};
        color: var(--color-accent-text);
      }
      [data-theme="midnight"] .notif-settings__quiet-note {
        background: ${t.cBgDarkSecondary};
      }
      [data-theme="midnight"] .notif-settings__quiet-note svg { color: var(--color-accent-text); }
      [data-theme="midnight"] .notif-settings__guardian-ring { border-color: ${t.cPersonaPrimaryDark}; }
      [data-theme="midnight"] .notif-settings__guardian-icon {
        background: linear-gradient(135deg, ${t.cPersonaTintDark25}, ${t.cPersonaTintDark10});
        color: var(--color-accent-text);
      }
      [data-theme="midnight"] .notif-settings__capability {
        background: ${t.cBgDarkSecondary};
      }
      [data-theme="midnight"] .notif-settings__capability-badge {
        background: ${t.cPersonaTintDark20};
        color: var(--color-accent-text);
      }
      [data-theme="midnight"] .notif-settings__upcoming-intro-icon {
        background: ${t.cPersonaTintDark20};
        color: var(--color-accent-text);
      }

      @media (prefers-reduced-motion: reduce) {
        .notif-settings { transition: opacity ${DURATION.FAST}ms linear; }
        .notif-settings__card { transition: none; }
        .notif-settings__loading-spinner { animation: none; }
      }

      @media (max-width: 480px) {
        .notif-settings__card {
          max-width: 100%;
          max-height: 100%;
          border-radius: 0;
        }
      }
    `;
}

export function getNotificationDialogMidnightStyles(t: NotificationCssTokens): string {
  return `${part1(t)}\n\n${part2(t)}`;
}
