import { DURATION } from '../../config/animation-constants.js';

export const REL_CARD_CONTENT_STYLES_2 = `
    .rc-empty-inline {
      font-size: var(--text-sm, 0.875rem);
      color: var(--color-text-muted, #a89b8c);
      padding: var(--space-2, 0.5rem) 0;
    }

    .rc-event-date {
      width: 48px;
      height: 48px;
      background: var(--persona-tint, rgba(74, 103, 65, 0.08));
      border-radius: var(--radius-md, 0.5rem);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .rc-event-date-month {
      font-size: var(--text-xxs, 0.625rem);
      font-weight: 600;
      text-transform: uppercase;
      color: var(--persona-primary, #4a6741);
    }

    .rc-event-date-day {
      font-size: var(--text-lg, 1.125rem);
      font-weight: 700;
      color: var(--color-text-primary, #2C2520);
      line-height: 1;
    }

    .rc-event-info {
      flex: 1;
      min-width: 0;
    }

    .rc-event-title {
      font-weight: 500;
      font-size: var(--text-sm, 0.875rem);
      color: var(--color-text-primary, #2C2520);
    }

    .rc-event-meta {
      font-size: var(--text-xs, 0.75rem);
      color: var(--color-text-muted, #a89b8c);
      margin-top: var(--space-0-5, 0.125rem);
    }

    .rc-notes-section {
      margin-bottom: var(--space-5, 1.25rem);
    }

    .rc-notes-label {
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      color: var(--color-text-muted, #a89b8c);
      margin-bottom: var(--space-2, 0.5rem);
      display: flex;
      align-items: center;
      gap: var(--space-2, 0.5rem);
    }

    .rc-notes-content {
      font-size: var(--text-sm, 0.875rem);
      color: var(--color-text-secondary, #5a4a42);
      line-height: 1.6;
    }

    .rc-interests {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2, 0.5rem);
    }

    .rc-interest-tag {
      padding: var(--space-1-5, 0.375rem) var(--space-3, 0.75rem);
      background: var(--persona-tint, rgba(74, 103, 65, 0.08));
      border-radius: var(--radius-full, 50%);
      font-size: var(--text-sm, 0.875rem);
      color: var(--persona-primary, #4a6741);
      font-weight: 500;
    }

    .rc-sensitive-tag {
      padding: var(--space-1-5, 0.375rem) var(--space-3, 0.75rem);
      background: rgba(204, 68, 68, 0.08);
      border-radius: var(--radius-full, 50%);
      font-size: var(--text-sm, 0.875rem);
      color: var(--color-semantic-error, #c44);
      font-weight: 500;
    }

    .rc-empty {
      text-align: center;
      padding: var(--space-10, 2.5rem) var(--space-6, 1.5rem);
      color: var(--color-text-muted, #a89b8c);
    }

    .rc-empty-icon {
      width: 48px;
      height: 48px;
      margin: 0 auto var(--space-4, 1rem);
      opacity: 0.4;
    }

    .rc-empty-title {
      font-size: var(--text-base, 1rem);
      font-weight: 500;
      color: var(--color-text-secondary, #5a4a42);
      margin-bottom: var(--space-2, 0.5rem);
    }

    .rc-empty-text {
      font-size: var(--text-sm, 0.875rem);
      line-height: 1.5;
      max-width: min(280px, 100%);
      margin: 0 auto;
    }

    .rc-add-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2, 0.5rem);
      width: 100%;
      padding: var(--space-3, 0.75rem);
      margin-top: var(--space-4, 1rem);
      border: 2px dashed var(--color-border, rgba(44, 37, 32, 0.15));
      border-radius: var(--radius-lg, 1rem);
      background: transparent;
      color: var(--color-text-muted, #a89b8c);
      font-size: var(--text-sm, 0.875rem);
      font-weight: 500;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .rc-add-btn:hover {
      border-color: var(--persona-primary, #4a6741);
      color: var(--persona-primary, #4a6741);
      background: var(--persona-tint, rgba(74, 103, 65, 0.03));
    }

    .rc-add-btn:focus-visible {
      outline: 2px solid var(--persona-primary, #4a6741);
      outline-offset: 2px;
    }

    .rc-add-btn svg {
      width: 18px;
      height: 18px;
    }

    .rc-loading {
      text-align: center;
      padding: var(--space-10, 2.5rem);
      color: var(--color-text-muted, #a89b8c);
      font-size: var(--text-sm, 0.875rem);
    }

    @media (max-width: 640px) {
      .relationship-card {
        width: 100%;
        max-width: none;
        max-height: 100vh;
        border-radius: var(--radius-xl, 1.25rem) var(--radius-xl, 1.25rem) 0 0;
        margin-top: auto;
      }

      .rc-person {
        flex-direction: column;
        align-items: center;
        text-align: center;
      }

      .rc-strength {
        justify-content: center;
      }

      .rc-quick-actions {
        justify-content: center;
        flex-wrap: wrap;
      }

      .rc-tabs {
        overflow-x: auto;
        padding: var(--space-2, 0.5rem) var(--space-4, 1rem);
      }

      .rc-tab {
        white-space: nowrap;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .relationship-card-overlay,
      .relationship-card,
      .rc-tab,
      .rc-quick-action,
      .rc-add-btn,
      .rc-close {
        transition: none;
      }
    }
`;
