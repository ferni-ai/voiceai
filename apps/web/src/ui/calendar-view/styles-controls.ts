import { DURATION, EASING } from '../../config/animation-constants.js';

export const CALENDAR_CONTROL_STYLES = `
      .calendar-view__empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--space-8, 32px);
        text-align: center;
      }

      .calendar-view__empty-icon {
        width: 48px;
        height: 48px;
        color: var(--color-text-muted, #756a5e);
        opacity: 0.5;
        margin-bottom: var(--space-3, 12px);
      }

      .calendar-view__empty-icon svg {
        width: 100%;
        height: 100%;
      }

      .calendar-view__empty p {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted, #756a5e);
        margin: 0;
      }

      .calendar-view__disconnected {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--space-10, 40px) var(--space-5, 20px);
        text-align: center;
      }

      .calendar-view__disconnected-icon {
        width: 64px;
        height: 64px;
        color: var(--color-alex, #5a6b8a);
        opacity: 0.5;
        margin-bottom: var(--space-4, 16px);
      }

      .calendar-view__disconnected-icon svg {
        width: 100%;
        height: 100%;
      }

      .calendar-view__disconnected h3 {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary, #2c2520);
        margin: 0 0 var(--space-2, 8px);
      }

      .calendar-view__disconnected p {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted, #756a5e);
        margin: 0 0 var(--space-5, 20px);
        max-width: min(280px, 100%);
      }

      .calendar-view__providers {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
        width: 100%;
        max-width: min(280px, 100%);
        margin-bottom: var(--space-4, 16px);
      }

      .calendar-view__provider-btn {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px) var(--space-4, 16px);
        background: var(--color-background-secondary, rgba(44, 37, 32, 0.05));
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.08));
        border-radius: var(--radius-lg, 12px);
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary, #2c2520);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-view__provider-btn:hover {
        background: var(--color-background-tertiary, rgba(44, 37, 32, 0.08));
        border-color: var(--color-alex, #5a6b8a);
      }

      .calendar-view__provider-btn:focus-visible {
        outline: 2px solid var(--color-alex, #5a6b8a);
        outline-offset: 2px;
      }

      .calendar-view__provider-btn svg {
        flex-shrink: 0;
      }

      .calendar-view__settings-link {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        padding: var(--space-2, 8px);
        background: transparent;
        border: none;
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, #756a5e);
        cursor: pointer;
        transition: color ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-view__settings-link:hover {
        color: var(--color-text-secondary, #a89b8c);
      }

      .calendar-view__settings-link:focus-visible {
        outline: 2px solid var(--color-alex, #5a6b8a);
        outline-offset: 2px;
      }

      .calendar-view__settings-link svg {
        width: 14px;
        height: 14px;
      }

      .calendar-view__loading {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--space-10, 40px);
      }

      .calendar-view__spinner {
        width: 32px;
        height: 32px;
        border: 3px solid var(--color-border-subtle, rgba(44, 37, 32, 0.1));
        border-top-color: var(--color-alex, #5a6b8a);
        border-radius: 50%;
        animation: calendar-spin 1s linear infinite;
        margin-bottom: var(--space-3, 12px);
      }

      @keyframes calendar-spin {
        to { transform: rotate(360deg); }
      }

      .calendar-view__loading p {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted, #756a5e);
        margin: 0;
      }

      .calendar-view__error {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--space-10, 40px);
        text-align: center;
      }

      .calendar-view__error p {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted, #756a5e);
        margin: 0 0 var(--space-4, 16px);
      }

      .calendar-view__btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        padding: var(--space-3, 12px) var(--space-5, 20px);
        border: none;
        border-radius: var(--radius-full, 9999px);
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-view__btn svg {
        width: 16px;
        height: 16px;
      }

      .calendar-view__btn--primary {
        background: var(--color-alex, #5a6b8a);
        color: white;
      }

      .calendar-view__btn--primary:hover {
        background: var(--color-alex-dark, #4a5a73);
      }

      .calendar-view__btn--secondary {
        background: var(--color-background-secondary, rgba(44, 37, 32, 0.05));
        color: var(--color-text-primary, #2c2520);
      }

      .calendar-view__btn--secondary:hover {
        background: var(--color-background-tertiary, rgba(44, 37, 32, 0.1));
      }

      .calendar-view__btn:focus-visible {
        outline: 2px solid var(--color-alex, #5a6b8a);
        outline-offset: 2px;
      }

      .calendar-view__month {
        display: flex;
        flex-direction: column;
        gap: var(--space-3, 12px);
        padding: var(--space-2, 8px) 0;
      }

      .calendar-view__month-nav {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-4, 16px);
        padding: 0 var(--space-2, 8px);
      }`;
