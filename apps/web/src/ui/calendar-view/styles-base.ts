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
        background: rgba(44, 37, 32, 0.75);
      }

      .calendar-view__wrapper {
        position: relative;
        width: 100%;
        max-width: clamp(392px, 90vw, 560px);
        max-height: 85vh;
        background: var(--color-background-elevated, #fffdfb);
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
        border-bottom: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.05));
      }

      .calendar-view__icon {
        width: 32px;
        height: 32px;
        color: var(--color-alex, #5a6b8a);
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
        color: var(--color-text-primary, #2c2520);
        margin: 0;
      }

      .calendar-view__date {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted, #756a5e);
        margin: 0;
      }

      .calendar-view__close {
        width: var(--space-11, 44px); height: var(--space-11, 44px);
        margin-inline-start: auto;
        border-radius: 50%;
        border: none;
        background: var(--color-background-secondary, rgba(44, 37, 32, 0.05));
        color: var(--color-text-secondary, #a89b8c);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-view__close:hover {
        background: var(--color-background-tertiary, rgba(44, 37, 32, 0.1));
        color: var(--color-text-primary, #2c2520);
      }

      .calendar-view__close:focus-visible {
        outline: 2px solid var(--color-alex, #5a6b8a);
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
        border-bottom: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.05));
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
        color: var(--color-text-muted, #756a5e);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-view__tab svg { width: 16px; height: 16px; flex-shrink: 0; }
      @container (max-width: 480px) { .calendar-view__tab { flex-direction: column; gap: 2px; padding: 6px 4px; font-size: var(--text-xs, 0.75rem); } }

      .calendar-view__tab:hover {
        background: var(--color-background-secondary, rgba(44, 37, 32, 0.05));
        color: var(--color-text-secondary, #a89b8c);
      }

      .calendar-view__tab--active {
        background: var(--color-alex-tint, rgba(90, 107, 138, 0.1));
        color: var(--color-alex, #5a6b8a);
      }

      .calendar-view__tab--active:hover {
        background: var(--color-alex-tint, rgba(90, 107, 138, 0.15));
        color: var(--color-alex, #5a6b8a);
      }

      .calendar-view__tab:focus-visible {
        outline: 2px solid var(--color-alex, #5a6b8a);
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
        background: var(--color-alex-tint, rgba(90, 107, 138, 0.08));
        border-radius: var(--radius-lg, 12px);
        margin-bottom: var(--space-4, 16px);
      }

      .calendar-view__summary--clear {
        background: var(--color-ferni-tint, rgba(74, 103, 65, 0.08));
      }

      .calendar-view__summary--busy {
        background: var(--color-maya-tint, rgba(166, 122, 106, 0.1));
      }

      .calendar-view__summary-icon {
        width: 24px;
        height: 24px;
        color: var(--color-alex, #5a6b8a);
      }

      .calendar-view__summary--clear .calendar-view__summary-icon {
        color: var(--color-ferni-on-surface);
      }

      .calendar-view__summary--busy .calendar-view__summary-icon {
        color: var(--color-maya-text, #8a6153);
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
        color: var(--color-text-primary, #2c2520);
      }

      .calendar-view__summary-text span {
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, #756a5e);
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
        background: var(--color-background-secondary, rgba(44, 37, 32, 0.03));
        border-radius: var(--radius-lg, 12px);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-view__event:hover {
        background: var(--color-background-tertiary, rgba(44, 37, 32, 0.06));
      }`;
