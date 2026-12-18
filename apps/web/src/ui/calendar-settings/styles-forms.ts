/**
 * Calendar Settings Loading, Error, Apple Setup Form & Mobile Styles
 *
 * @module calendar-settings/styles-forms
 */

const CALENDAR_FORM_STYLES = `
    .calendar-settings__loading {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: var(--ma-contemplation) var(--ma-rest);
    }

    .calendar-settings__spinner {
      width: 32px;
      height: 32px;
      border: 3px solid var(--color-border-subtle);
      border-top-color: var(--color-accent-primary);
      border-radius: var(--radius-full);
      animation: calendar-spin var(--duration-celebration) var(--ease-linear) infinite;
      margin-bottom: var(--ma-breath);
    }

    .calendar-settings__loading p {
      font-family: var(--font-body);
      font-size: var(--text-sm);
      color: var(--color-text-muted);
      margin: 0;
    }

    .calendar-settings__error {
      text-align: center;
      padding: var(--ma-rest);
    }

    .calendar-settings__error p {
      font-family: var(--font-body);
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
      margin: 0 0 var(--ma-breath) 0;
    }

    .calendar-settings__back {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      padding: 0;
      background: transparent;
      border: none;
      color: var(--color-text-secondary);
      cursor: pointer;
      transition: all var(--duration-fast) var(--ease-standard);
    }

    .calendar-settings__back:hover {
      color: var(--color-text-primary);
    }

    .calendar-settings__apple-setup h3 {
      font-family: var(--font-display);
      font-size: var(--text-base);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-primary);
      margin: 0 0 var(--space-4) 0;
    }

    .calendar-settings__apple-steps {
      margin-bottom: var(--ma-rest);
    }

    .calendar-settings__apple-steps ol {
      margin: 0;
      padding-left: var(--space-6);
      color: var(--color-text-secondary);
      font-family: var(--font-body);
      font-size: var(--text-sm);
      line-height: var(--leading-normal);
    }

    .calendar-settings__apple-steps li {
      margin-bottom: var(--space-2);
    }

    .calendar-settings__apple-steps a {
      color: var(--color-accent-primary);
      text-decoration: none;
    }

    .calendar-settings__apple-steps a:hover {
      text-decoration: underline;
    }

    .calendar-settings__apple-form {
      display: flex;
      flex-direction: column;
      gap: var(--space-4);
    }

    .calendar-settings__form-group {
      display: flex;
      flex-direction: column;
      gap: var(--space-1);
    }

    .calendar-settings__form-group label {
      font-family: var(--font-body);
      font-size: var(--text-sm);
      font-weight: var(--font-weight-medium);
      color: var(--color-text-primary);
    }

    .calendar-settings__form-group input {
      padding: var(--space-3);
      font-family: var(--font-body);
      font-size: var(--text-base);
      color: var(--color-text-primary);
      background: var(--color-background-primary);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-sm);
      transition: border-color var(--duration-fast) var(--ease-standard);
    }

    .calendar-settings__form-group input:focus {
      outline: none;
      border-color: var(--color-accent-primary);
    }

    .calendar-settings__form-group input::placeholder {
      color: var(--color-text-muted);
    }

    .calendar-settings__form-group small {
      font-family: var(--font-body);
      font-size: var(--text-xs);
      color: var(--color-text-muted);
      margin-top: var(--space-1);
    }

    .calendar-settings__apple-actions {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-3);
      margin-top: var(--space-2);
    }

    .calendar-settings__error-message {
      padding: var(--space-3);
      background: var(--color-semantic-error-tint);
      color: var(--color-semantic-error);
      border-radius: var(--radius-sm);
      font-family: var(--font-body);
      font-size: var(--text-sm);
      margin-bottom: var(--space-2);
    }

    [data-theme="midnight"] .calendar-settings__services,
    [data-theme="midnight"] .calendar-settings__form-group input {
      background: var(--color-background-tertiary);
    }

    @media (max-width: 480px) {
      .calendar-settings__wrapper {
        max-width: 100%;
        border-radius: var(--radius-xl) var(--radius-xl) 0 0;
        margin-top: auto;
      }

      .calendar-settings__header,
      .calendar-settings__content {
        padding: var(--space-4);
      }

      .calendar-settings__actions,
      .calendar-settings__apple-actions {
        flex-direction: column;
      }

      .calendar-settings__apple-actions button {
        width: 100%;
      }
    }
`;

export function getCalendarFormStyles(): string {
  return CALENDAR_FORM_STYLES;
}
