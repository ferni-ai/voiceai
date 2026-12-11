import { DURATION, EASING } from '../../config/animation-constants.js';

export const CALENDAR_BASE_STYLES = `
      .calendar-view {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--ma-rest, 21px);
        opacity: 0;
        visibility: hidden;
        transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD}, visibility ${DURATION.SLOW}ms;
      }

      .calendar-view--visible {
        opacity: 1;
        visibility: visible;
      }

      .calendar-view__backdrop {
        position: absolute;
        inset: 0;
        background: var(--color-utility-backdrop);
      }

      .calendar-view__wrapper {
        position: relative;
        width: 100%;
        max-width: clamp(392px, 90vw, 560px);
        max-height: 85vh;
        background: var(--color-background-elevated);
        border-radius: var(--radius-2xl, 24px);
        box-shadow: var(--shadow-2xl);
        overflow: hidden;
        display: flex;
        flex-direction: column;
        transform: scale(0.95);
        transition: transform ${DURATION.SLOW}ms ${EASING.SPRING};
      }

      .calendar-view--visible .calendar-view__wrapper {
        transform: scale(1);
      }

      .calendar-view__header {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        padding: var(--space-5, 20px) var(--space-5, 20px) var(--space-4, 16px);
        border-bottom: 1px solid var(--color-border-subtle);
      }

      .calendar-view__icon {
        width: 32px;
        height: 32px;
        color: var(--color-alex);
      }

      .calendar-view__icon svg {
        width: 100%;
        height: 100%;
      }

      .calendar-view__header-content {
        flex: 1;
      }

      .calendar-view__title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
      }

      .calendar-view__date {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted);
        margin: 0;
      }

      .calendar-view__close {
        width: var(--space-11, 44px); height: var(--space-11, 44px);
        margin-inline-start: auto;
        border-radius: 50%;
        border: none;
        background: var(--color-background-secondary);
        color: var(--color-text-secondary);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-view__close:hover {
        background: var(--color-background-tertiary);
        color: var(--color-text-primary);
      }

      .calendar-view__close:focus-visible {
        outline: 2px solid var(--color-alex);
        outline-offset: 2px;
      }

      .calendar-view__close svg {
        width: 18px;
        height: 18px;
      }

      .calendar-view__tabs {
        display: flex;
        gap: var(--space-2, 8px);
        padding: var(--space-3, 12px) var(--space-5, 20px);
        border-bottom: 1px solid var(--color-border-subtle);
        container-type: inline-size; overflow-x: auto; scrollbar-width: none; flex-shrink: 0;
      }

      .calendar-view__tab {
        flex: 1 0 auto; white-space: nowrap;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        padding: var(--space-2, 8px) var(--space-3, 12px);
        border: none;
        border-radius: var(--radius-lg, 12px);
        background: transparent;
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-muted);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-view__tab svg { width: 16px; height: 16px; flex-shrink: 0; }
      @container (max-width: 480px) { .calendar-view__tab { flex-direction: column; gap: 2px; padding: 6px 4px; font-size: var(--text-xs, 0.75rem); } }

      .calendar-view__tab:hover {
        background: var(--color-background-secondary);
        color: var(--color-text-secondary);
      }

      .calendar-view__tab--active {
        background: var(--color-alex-tint);
        color: var(--color-alex);
      }

      .calendar-view__tab--active:hover {
        background: var(--color-alex-tint);
        color: var(--color-alex);
      }

      .calendar-view__tab:focus-visible {
        outline: 2px solid var(--color-alex);
        outline-offset: 2px;
      }

      .calendar-view__body {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-4, 16px) var(--space-5, 20px);
      }

      .calendar-view__summary {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px) var(--space-4, 16px);
        background: var(--color-alex-tint);
        border-radius: var(--radius-lg, 12px);
        margin-bottom: var(--space-4, 16px);
      }

      .calendar-view__summary--clear {
        background: var(--color-ferni-tint);
      }

      .calendar-view__summary--busy {
        background: var(--color-maya-tint);
      }

      .calendar-view__summary-icon {
        width: 24px;
        height: 24px;
        color: var(--color-alex);
      }

      .calendar-view__summary--clear .calendar-view__summary-icon {
        color: var(--color-ferni-on-surface);
      }

      .calendar-view__summary--busy .calendar-view__summary-icon {
        color: var(--color-maya-text);
      }

      .calendar-view__summary-icon svg {
        width: 100%;
        height: 100%;
      }

      .calendar-view__summary-text {
        display: flex;
        flex-direction: column;
      }

      .calendar-view__summary-text strong {
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
      }

      .calendar-view__summary-text span {
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
      }

      .calendar-view__events {
        display: flex;
        flex-direction: column;
        gap: var(--space-3, 12px);
      }

      .calendar-view__event {
        display: flex;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg, 12px);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-view__event:hover {
        background: var(--color-background-tertiary);
      }`;
