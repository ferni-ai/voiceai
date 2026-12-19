/**
 * Calendar Settings Forms & Apple Setup Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module calendar-settings/styles-forms
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { CalendarCssTokens } from './types.js';

function part1(t: CalendarCssTokens): string {
  return `
      .calendar-settings__btn:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }

      .calendar-settings__btn--syncing svg {
        animation: calendar-spin ${t.d1} linear infinite;
      }

      @keyframes calendar-spin {
        to { transform: rotate(360deg); }
      }

      /* ========================================================================
         NOTIFICATIONS SECTION
         ======================================================================== */
      .calendar-settings__notifications-section {
        margin-top: var(--ma-rest, 21px);
        padding-top: var(--ma-breath, 13px);
        border-top: 1px solid ${t.c2};
      }

      .calendar-settings__section-title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: ${t.c6};
        margin: 0 0 var(--ma-breath, 13px) 0;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .calendar-settings__notification-toggles {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      .calendar-settings__toggle {
        display: flex;
        align-items: flex-start;
        gap: var(--space-3, 12px);
        padding: var(--space-2, 8px) 0;
        cursor: pointer;
      }

      .calendar-settings__toggle input[type="checkbox"] {
        width: 18px;
        height: 18px;
        margin: 2px 0 0 0;
        accent-color: ${t.c3};
        cursor: pointer;
        flex-shrink: 0;
      }

      .calendar-settings__toggle-label {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .calendar-settings__toggle-title {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: ${t.c4};
      }

      .calendar-settings__toggle-desc {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: ${t.c10};
        line-height: 1.4;
      }

      /* ========================================================================
         CONFLICTS SECTION
         ======================================================================== */
      .calendar-settings__conflicts-section {
        margin-top: var(--ma-rest, 21px);
        padding-top: var(--ma-breath, 13px);
        border-top: 1px solid ${t.c2};
      }

      .calendar-settings__btn--full {
        width: 100%;
        justify-content: center;
      }

      /* ========================================================================
         PRIVACY NOTE
         ======================================================================== */
      .calendar-settings__privacy {
        margin-top: var(--ma-breath, 13px);
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: ${t.c10};
        text-align: center;
      }

      /* ========================================================================
         LOADING
         ======================================================================== */
      .calendar-settings__loading {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: var(--ma-vastness, 89px) var(--ma-rest, 21px);
      }

      .calendar-settings__spinner {
        width: 32px;
        height: 32px;
        border: 3px solid ${t.c19};
        border-top-color: ${t.c3};
        border-radius: 50%;
        animation: calendar-spin ${t.d2} linear infinite;
        margin-bottom: var(--ma-breath, 13px);
      }

      .calendar-settings__loading p {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: ${t.c10};
        margin: 0;
      }`;
}

function part2(t: CalendarCssTokens): string {
  return `
      /* ========================================================================
         ERROR
         ======================================================================== */
      .calendar-settings__error {
        text-align: center;
        padding: var(--ma-rest, 21px);
      }

      .calendar-settings__error p {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: ${t.c6};
        margin: 0 0 var(--ma-breath, 13px) 0;
      }

      /* ========================================================================
         DARK THEME
         ======================================================================== */
      [data-theme="midnight"] .calendar-settings__wrapper {
        background: ${t.c20};
      }

      [data-theme="midnight"] .calendar-settings__title,
      [data-theme="midnight"] .calendar-settings__status-label,
      [data-theme="midnight"] .calendar-settings__info-value,
      [data-theme="midnight"] .calendar-settings__benefits h3 {
        color: ${t.c21};
      }

      [data-theme="midnight"] .calendar-settings__status--connected {
        background: var(--persona-tint);
      }

      [data-theme="midnight"] .calendar-settings__status--disconnected {
        background: ${t.c22};
      }

      [data-theme="midnight"] .calendar-settings__status-icon {
        background: ${t.c20};
      }

      [data-theme="midnight"] .calendar-settings__close {
        background: ${t.c23};
        color: ${t.c24};
      }

      [data-theme="midnight"] .calendar-settings__services {
        background: ${t.c23};
      }

      [data-theme="midnight"] .calendar-settings__service-name {
        color: ${t.c21};
      }

      [data-theme="midnight"] .calendar-settings__service-status--active {
        background: ${t.c25};
        color: ${t.c26};
      }

      [data-theme="midnight"] .calendar-settings__btn--secondary {
        background: ${t.c23};
        color: ${t.c21};
      }

      /* ========================================================================
         APPLE SETUP
         ======================================================================== */
      .calendar-settings__back {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        padding: 0;
        background: transparent;
        border: none;
        color: ${t.c6};
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-settings__back:hover {
        color: ${t.c4};
      }

      .calendar-settings__apple-setup h3 {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-base, 1rem);
        font-weight: var(--font-weight-semibold, 600);
        color: ${t.c4};
        margin: 0 0 var(--space-4, 16px) 0;
      }

      .calendar-settings__apple-steps {
        margin-bottom: var(--ma-rest, 21px);
      }

      .calendar-settings__apple-steps ol {
        margin: 0;
        padding-left: var(--space-6, 24px);
        color: ${t.c6};
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        line-height: 1.6;
      }

      .calendar-settings__apple-steps li {
        margin-bottom: var(--space-2, 8px);
      }

      .calendar-settings__apple-steps a {
        color: ${t.c3};
        text-decoration: none;
      }

      .calendar-settings__apple-steps a:hover {
        text-decoration: underline;
      }

      .calendar-settings__apple-form {
        display: flex;
        flex-direction: column;
        gap: var(--space-4, 16px);
      }`;
}

export function getCalendarFormStyles(t: CalendarCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
