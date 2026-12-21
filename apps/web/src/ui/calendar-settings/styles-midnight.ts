/**
 * Calendar Settings Midnight Theme & Responsive Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module calendar-settings/styles-midnight
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { CalendarCssTokens } from './types.js';

function part1(t: CalendarCssTokens): string {
  return `
      .calendar-settings__form-group {
        display: flex;
        flex-direction: column;
        gap: var(--space-1, 4px);
      }

      .calendar-settings__form-group label {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: ${t.c4};
      }

      .calendar-settings__form-group input {
        padding: var(--space-3, 12px);
        font-family: var(--font-body);
        font-size: var(--text-base, 1rem);
        color: ${t.c4};
        background: ${t.c27};
        border: 1px solid ${t.c28};
        border-radius: var(--radius-md, 8px);
        transition: border-color ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-settings__form-group input:focus {
        outline: none;
        border-color: ${t.c3};
      }

      .calendar-settings__form-group input::placeholder {
        color: ${t.c10};
      }

      .calendar-settings__form-group small {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: ${t.c10};
        margin-top: var(--space-1, 4px);
      }

      .calendar-settings__apple-actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-3, 12px);
        margin-top: var(--space-2, 8px);
      }

      .calendar-settings__error-message {
        padding: var(--space-3, 12px);
        background: ${t.c29};
        color: ${t.c18};
        border-radius: var(--radius-md, 8px);
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        margin-bottom: var(--space-2, 8px);
      }

      [data-theme="midnight"] .calendar-settings__form-group input {
        background: ${t.c23};
        border-color: ${t.c30};
        color: ${t.c21};
      }

      [data-theme="midnight"] .calendar-settings__apple-setup h3 {
        color: ${t.c21};
      }

      [data-theme="midnight"] .calendar-settings__apple-steps ol {
        color: ${t.c24};
      }

      /* ========================================================================
         MOBILE
         ======================================================================== */
      @media (max-width: 480px) {
        .calendar-settings__wrapper {
          max-width: 100%;
          border-radius: var(--radius-xl, 16px) var(--radius-xl, 16px) 0 0;
          margin-top: auto;
        }

        .calendar-settings__header,
        .calendar-settings__content {
          padding: var(--space-4, 16px);
        }

        .calendar-settings__actions {
          flex-direction: column;
        }

        .calendar-settings__apple-actions {
          flex-direction: column;
        }

        .calendar-settings__apple-actions button {
          width: 100%;
        }
      }
    `;
}

export function getCalendarMidnightStyles(t: CalendarCssTokens): string {
  return `${part1(t)}`;
}
