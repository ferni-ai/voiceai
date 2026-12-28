/**
 * Calendar Settings Base & Status Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module calendar-settings/styles-base
 */

import { DURATION, EASING, prefersReducedMotion } from '../../config/animation-constants.js';
import type { CalendarCssTokens } from './types.js';

function part1(t: CalendarCssTokens): string {
  return `
      /* ========================================================================
         CALENDAR SETTINGS OVERLAY
         ======================================================================== */
      .calendar-settings {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--ma-rest, 21px);
        background: ${t.c31};
        opacity: 0;
        visibility: hidden;
        transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD}, visibility ${DURATION.SLOW}ms;
      }

      .calendar-settings--visible {
        opacity: 1;
        visibility: visible;
      }

      .calendar-settings__wrapper {
        width: 100%;
        max-width: min(400px, 100%);
        background: ${t.c1};
        border: 1px solid ${t.c2};
        border-radius: var(--radius-xl, 1.5rem);
        box-shadow: var(--shadow-2xl, 0 24px 48px ${t.c32});
        transform: ${prefersReducedMotion() ? 'none' : 'scale(0.95)'};
        transition: transform ${DURATION.SLOW}ms ${EASING.SPRING};
      }

      .calendar-settings--visible .calendar-settings__wrapper {
        transform: scale(1);
      }

      /* ========================================================================
         HEADER
         ======================================================================== */
      .calendar-settings__header {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        padding: var(--ma-rest, 21px) var(--ma-silence, 34px);
        border-bottom: 1px solid ${t.c2};
      }

      .calendar-settings__icon {
        width: 24px;
        height: 24px;
        color: ${t.c3};
      }

      .calendar-settings__icon svg {
        width: 100%;
        height: 100%;
      }

      .calendar-settings__title {
        flex: 1;
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-semibold, 600);
        color: ${t.c4};
        margin: 0;
      }

      .calendar-settings__close {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 32px;
        height: 32px;
        padding: 0;
        background: ${t.c5};
        border: none;
        border-radius: var(--radius-full, 9999px);
        color: ${t.c6};
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-settings__close:hover {
        background: ${t.c7};
        color: ${t.c4};
      }

      .calendar-settings__close svg {
        width: 16px;
        height: 16px;
      }

      /* ========================================================================
         CONTENT
         ======================================================================== */
      .calendar-settings__content {
        padding: var(--ma-rest, 21px) var(--ma-silence, 34px);
      }

      /* ========================================================================
         STATUS
         ======================================================================== */
      .calendar-settings__status {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        padding: var(--ma-breath, 13px);
        border-radius: var(--radius-lg, 0.75rem);
        margin-bottom: var(--ma-rest, 21px);
      }

      .calendar-settings__status--connected {
        background: ${t.c8};
      }

      .calendar-settings__status--disconnected {
        background: ${t.c7};
      }`;
}

function part2(t: CalendarCssTokens): string {
  return `
      .calendar-settings__status-icon {
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: ${t.c1};
        border-radius: var(--radius-full, 9999px);
        flex-shrink: 0;
      }

      .calendar-settings__status--connected .calendar-settings__status-icon {
        color: ${t.c9};
      }

      .calendar-settings__status--disconnected .calendar-settings__status-icon {
        color: ${t.c10};
      }

      .calendar-settings__status-icon svg {
        width: 16px;
        height: 16px;
      }

      .calendar-settings__status-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .calendar-settings__status-label {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: ${t.c4};
      }

      .calendar-settings__status-detail {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: ${t.c10};
      }

      /* ========================================================================
         INFO ROWS
         ======================================================================== */
      .calendar-settings__info {
        display: flex;
        justify-content: space-between;
        padding: var(--space-2, 8px) 0;
        border-bottom: 1px solid ${t.c2};
      }

      .calendar-settings__info:last-of-type {
        margin-bottom: var(--ma-rest, 21px);
      }

      .calendar-settings__info-label {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: ${t.c10};
      }

      .calendar-settings__info-value {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: ${t.c4};
      }

      /* ========================================================================
         CONNECTED SERVICES
         ======================================================================== */
      .calendar-settings__services {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
        margin-bottom: var(--ma-rest, 21px);
        padding: var(--space-3, 12px);
        background: ${t.c11};
        border-radius: var(--radius-lg, 12px);
      }

      .calendar-settings__service {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
      }

      .calendar-settings__service-icon {
        width: 20px;
        height: 20px;
        color: ${t.c10};
      }

      .calendar-settings__service-icon svg {
        width: 100%;
        height: 100%;
      }

      .calendar-settings__service-name {
        flex: 1;
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: ${t.c4};
      }

      .calendar-settings__service-status {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        padding: 2px 8px;
        border-radius: var(--radius-full, 9999px);
      }

      .calendar-settings__service-status--active {
        background: ${t.c12};
        color: ${t.c13};
      }

      /* ========================================================================
         BENEFITS
         ======================================================================== */
      .calendar-settings__benefits {
        margin-bottom: var(--ma-rest, 21px);
      }`;
}

export function getCalendarBaseStyles(t: CalendarCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
