/**
 * Calendar Settings Provider Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module calendar-settings/styles-providers
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { CalendarCssTokens } from './types.js';

function part1(t: CalendarCssTokens): string {
  return `
      .calendar-settings__benefits h3 {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: ${t.c4};
        margin: 0 0 var(--space-2, 8px) 0;
      }

      .calendar-settings__benefits ul {
        margin: 0;
        padding: 0 0 0 var(--space-4, 16px);
        list-style: disc;
      }

      .calendar-settings__benefits li {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: ${t.c6};
        margin-bottom: var(--space-1, 4px);
        line-height: 1.5;
      }

      /* ========================================================================
         ACTIONS
         ======================================================================== */
      .calendar-settings__actions {
        display: flex;
        gap: var(--space-2, 8px);
      }

      .calendar-settings__btn {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        flex: 1;
        padding: var(--space-3, 12px) var(--space-4, 16px);
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        border: none;
        border-radius: var(--radius-lg, 0.75rem);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-settings__btn svg {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
      }

      .calendar-settings__btn--small {
        flex: 0;
        padding: var(--space-2, 8px) var(--space-3, 12px);
        font-size: var(--text-xs, 0.75rem);
      }

      .calendar-settings__btn--ghost {
        background: transparent;
        color: ${t.c10};
      }

      .calendar-settings__btn--ghost:hover {
        background: ${t.c7};
        color: ${t.c6};
      }

      /* ========================================================================
         NATIVE CALENDAR SECTION
         ======================================================================== */
      .calendar-settings__native {
        padding: var(--space-4, 16px);
        background: ${t.c14};
        border-radius: var(--radius-lg, 12px);
        margin-bottom: var(--ma-rest, 21px);
      }

      .calendar-settings__native-header {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        margin-bottom: var(--space-2, 8px);
      }

      .calendar-settings__native-description {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: ${t.c6};
        margin: 0;
        line-height: 1.5;
      }

      .calendar-settings__status-icon--success {
        color: ${t.c13};
      }

      /* ========================================================================
         DIVIDER
         ======================================================================== */
      .calendar-settings__divider {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        margin: var(--ma-rest, 21px) 0;
      }

      .calendar-settings__divider::before,
      .calendar-settings__divider::after {
        content: '';
        flex: 1;
        height: 1px;
        background: ${t.c15};
      }

      .calendar-settings__divider span {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: ${t.c10};
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }`;
}

function part2(t: CalendarCssTokens): string {
  return `
      /* ========================================================================
         PROVIDERS
         ======================================================================== */
      .calendar-settings__providers {
        display: flex;
        flex-direction: column;
        gap: var(--space-3, 12px);
      }

      .calendar-settings__provider {
        padding: var(--space-3, 12px);
        border: 1px solid ${t.c15};
        border-radius: var(--radius-lg, 12px);
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-settings__provider--connected {
        background: ${t.c7};
      }

      .calendar-settings__provider--available:hover {
        border-color: ${t.c16};
        background: ${t.c7};
      }

      .calendar-settings__provider-header {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
      }

      .calendar-settings__provider-icon {
        width: 24px;
        height: 24px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }

      .calendar-settings__provider-icon svg {
        width: 20px;
        height: 20px;
      }

      .calendar-settings__provider-info {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .calendar-settings__provider-name {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: ${t.c4};
      }

      .calendar-settings__provider-status {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: ${t.c10};
      }

      .calendar-settings__provider-badge {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        padding: 2px 8px;
        border-radius: var(--radius-full, 9999px);
      }

      .calendar-settings__provider-badge--synced {
        background: ${t.c12};
        color: ${t.c13};
      }

      .calendar-settings__provider-badge--soon {
        background: ${t.c5};
        color: ${t.c10};
      }

      .calendar-settings__provider-meta {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: ${t.c10};
        margin-top: var(--space-2, 8px);
        margin-left: 36px;
      }

      .calendar-settings__provider-actions {
        display: flex;
        gap: var(--space-2, 8px);
        margin-top: var(--space-3, 12px);
        margin-left: 36px;
      }

      .calendar-settings__btn--primary {
        background: ${t.c3};
        color: var(--color-text-on-accent);
      }

      .calendar-settings__btn--primary:hover {
        background: ${t.c17};
      }

      .calendar-settings__btn--secondary {
        background: ${t.c5};
        color: ${t.c4};
      }

      .calendar-settings__btn--secondary:hover {
        background: ${t.c7};
      }

      .calendar-settings__btn--danger {
        background: transparent;
        color: ${t.c18};
        border: 1px solid ${t.c18};
      }

      .calendar-settings__btn--danger:hover {
        background: ${t.c18};
        color: white;
      }`;
}

export function getCalendarProviderStyles(t: CalendarCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
