/**
 * Notification Settings Controls & Hero Styles
 *
 * Verbatim CSS for toggles, time inputs, footer buttons, loading spinner,
 * and hero section.
 *
 * @module notification-settings/styles-controls
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { NotificationCssTokens } from './types.js';

function part1(t: NotificationCssTokens): string {
  return `      /* Toggle switch */
      .notif-settings__toggle {
        position: relative;
        width: 48px;
        height: 28px;
        cursor: pointer;
        flex-shrink: 0;
      }

      .notif-settings__toggle input {
        position: absolute;
        opacity: 0;
        width: 100%;
        height: 100%;
        cursor: pointer;
      }

      .notif-settings__toggle-track {
        position: absolute;
        inset: 0;
        pointer-events: none; /* drawing only: clicks land on the switch underneath */
        background: ${t.cBgTertiary};
        border-radius: var(--radius-full, 9999px);
        transition: background ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .notif-settings__toggle-track::after {
        content: '';
        position: absolute;
        top: 2px;
        left: 2px;
        width: 24px;
        height: 24px;
        background: white;
        border-radius: 50%;
        box-shadow: var(--shadow-sm, 0 1px 2px ${t.cToggleShadow});
        transition: transform ${DURATION.FAST}ms ${EASING.SPRING};
      }

      .notif-settings__toggle input:focus-visible + .notif-settings__toggle-track { outline: 2px solid ${t.cFerni}; outline-offset: 2px; }
      .notif-settings__toggle input:checked + .notif-settings__toggle-track {
        background: ${t.cAccentPrimary};
      }

      .notif-settings__toggle input:checked + .notif-settings__toggle-track::after {
        transform: translateX(20px);
      }

      /* Time inputs */
      .notif-settings__time-row {
        display: flex;
        gap: var(--space-4, 16px);
      }

      .notif-settings__time-field {
        flex: 1;
      }

      .notif-settings__time-field label {
        display: block;
        font-family: var(--font-body);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        margin-bottom: var(--space-1);
      }

      .notif-settings__time-field input {
        width: 100%;
        padding: var(--space-2) var(--space-3);
        font-family: var(--font-body);
        font-size: var(--text-sm);
        color: var(--color-text-primary);
        background: var(--color-background-secondary);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-md);
        outline: none;
      }

      .notif-settings__time-field input:focus {
        border-color: ${t.cAccentPrimary};
      }

      /* Footer */
      .notif-settings__footer {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-3, 12px);
        padding: var(--space-4, 16px) var(--space-6, 24px);
        border-top: 1px solid ${t.cBorderSubtle05};
      }

      .notif-settings__btn {
        padding: var(--space-3, 12px) var(--space-6, 24px);
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        border: none;
        border-radius: var(--radius-lg, 0.75rem);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }`;
}

function part2(t: NotificationCssTokens): string {
  return `      .notif-settings__btn--primary {
        background: ${t.cAccentPrimary};
        color: var(--color-text-on-accent);
      }

      .notif-settings__btn--primary:hover { background: ${t.cAccentHover}; }

      .notif-settings__btn--secondary {
        background: transparent;
        color: ${t.cTextMuted};
      }

      .notif-settings__btn--secondary:hover {
        color: ${t.cTextPrimary};
        background: ${t.cBgSecondary};
      }

      /* Loading state */
      .notif-settings__loading {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--space-12, 48px) var(--space-6, 24px);
        color: var(--color-text-muted);
        gap: var(--space-3, 12px);
      }

      .notif-settings__loading-spinner {
        width: 24px;
        height: 24px;
        border: 2px solid var(--color-border-subtle);
        border-top-color: ${t.cPersonaPrimary};
        border-radius: 50%;
        animation: notif-spin ${t.dSpin} linear infinite;
      }

      @keyframes notif-spin {
        to { transform: rotate(360deg); }
      }

      /* Hero Section */
      .notif-settings__hero {
        text-align: center;
        padding: var(--space-4, 16px) var(--space-2, 8px) var(--space-6, 24px);
        margin-bottom: var(--space-4, 16px);
        border-bottom: 1px solid ${t.cBorderSubtle05};
      }

      .notif-settings__hero-icon {
        width: 56px;
        height: 56px;
        margin: 0 auto var(--space-3, 12px);
        display: flex;
        align-items: center;
        justify-content: center;
        background: linear-gradient(135deg, ${t.cPersonaTint12}, ${t.cPersonaTint04});
        border-radius: var(--radius-full);
        color: var(--color-accent-text);
      }

      .notif-settings__hero-icon svg {
        width: 28px;
        height: 28px;
      }

      .notif-settings__hero-pulse {
        animation: heroPulse ${t.dPulse} ease-in-out infinite;
      }

      @keyframes heroPulse {
        0%, 100% { opacity: 0.4; transform: scale(1); }
        50% { opacity: 1; transform: scale(1.2); }
      }

      .notif-settings__hero-title {
        font-family: var(--font-display);
        font-size: var(--text-base, 1rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-2, 8px);
      }

      .notif-settings__hero-desc {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
        line-height: var(--leading-relaxed, 1.6);
        margin: 0;
        max-width: 280px;
        margin: 0 auto;
      }`;
}

export function getNotificationControlsStyles(t: NotificationCssTokens): string {
  return `${part1(t)}\n\n${part2(t)}`;
}
