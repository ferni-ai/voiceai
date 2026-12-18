/**
 * Calendar Settings Providers, Buttons, Notifications & Loading Styles
 *
 * @module calendar-settings/styles-providers
 */

const CALENDAR_PROVIDER_STYLES = `
    .calendar-settings__actions {
      display: flex;
      gap: var(--space-2);
    }

    .calendar-settings__btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2);
      flex: 1;
      padding: var(--space-3) var(--space-4);
      font-family: var(--font-body);
      font-size: var(--text-sm);
      font-weight: var(--font-weight-medium);
      border: none;
      border-radius: var(--radius-lg);
      cursor: pointer;
      transition: all var(--duration-fast) var(--ease-standard);
    }

    .calendar-settings__btn svg {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
    }

    .calendar-settings__btn--small {
      flex: 0;
      padding: var(--space-2) var(--space-3);
      font-size: var(--text-xs);
    }

    .calendar-settings__btn--ghost {
      background: transparent;
      color: var(--color-text-muted);
    }

    .calendar-settings__btn--ghost:hover {
      background: var(--color-background-secondary);
      color: var(--color-text-secondary);
    }

    .calendar-settings__btn--primary {
      background: var(--color-accent-primary);
      color: var(--color-text-on-accent);
    }

    .calendar-settings__btn--primary:hover {
      background: var(--color-accent-hover);
    }

    .calendar-settings__btn--secondary {
      background: var(--color-background-tertiary);
      color: var(--color-text-primary);
    }

    .calendar-settings__btn--secondary:hover {
      background: var(--color-background-secondary);
    }

    .calendar-settings__btn--danger {
      background: transparent;
      color: var(--color-semantic-error);
      border: 1px solid var(--color-semantic-error);
    }

    .calendar-settings__btn--danger:hover {
      background: var(--color-semantic-error);
      color: var(--color-semantic-on-error);
    }

    .calendar-settings__btn:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    .calendar-settings__btn--syncing svg {
      animation: calendar-spin var(--duration-dramatic) var(--ease-linear) infinite;
    }

    @keyframes calendar-spin {
      to { transform: rotate(360deg); }
    }

    .calendar-settings__divider {
      display: flex;
      align-items: center;
      gap: var(--space-3);
      margin: var(--ma-rest) 0;
    }

    .calendar-settings__divider::before,
    .calendar-settings__divider::after {
      content: '';
      flex: 1;
      height: 1px;
      background: var(--color-border-subtle);
    }

    .calendar-settings__divider span {
      font-family: var(--font-body);
      font-size: var(--text-xs);
      color: var(--color-text-muted);
      text-transform: uppercase;
      letter-spacing: var(--tracking-wider);
    }

    .calendar-settings__providers {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }

    .calendar-settings__provider {
      padding: var(--space-3);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-lg);
      transition: all var(--duration-fast) var(--ease-standard);
    }

    .calendar-settings__provider--connected {
      background: var(--color-background-secondary);
    }

    .calendar-settings__provider--available:hover {
      border-color: var(--color-accent-primary);
      background: var(--color-background-secondary);
    }

    .calendar-settings__provider-header {
      display: flex;
      align-items: center;
      gap: var(--space-3);
    }

    .calendar-settings__provider-icon {
      width: 24px;
      height: 24px;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .calendar-settings__provider-icon--apple {
      color: var(--color-text-secondary);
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
      font-size: var(--text-sm);
      font-weight: var(--font-weight-medium);
      color: var(--color-text-primary);
    }

    .calendar-settings__provider-status {
      font-family: var(--font-body);
      font-size: var(--text-xs);
      color: var(--color-text-muted);
    }

    .calendar-settings__provider-badge {
      font-family: var(--font-body);
      font-size: var(--text-xs);
      font-weight: var(--font-weight-medium);
      padding: 2px 8px;
      border-radius: var(--radius-full);
    }

    .calendar-settings__provider-badge--synced {
      background: var(--color-semantic-success-tint);
      color: var(--color-semantic-success);
    }

    .calendar-settings__provider-badge--soon {
      background: var(--color-background-tertiary);
      color: var(--color-text-muted);
    }

    .calendar-settings__provider-meta {
      font-family: var(--font-body);
      font-size: var(--text-xs);
      color: var(--color-text-muted);
      margin-top: var(--space-2);
      margin-left: 36px;
    }

    .calendar-settings__provider-actions {
      display: flex;
      gap: var(--space-2);
      margin-top: var(--space-3);
      margin-left: 36px;
    }

    .calendar-settings__notifications-section,
    .calendar-settings__conflicts-section {
      margin-top: var(--ma-rest);
      padding-top: var(--ma-breath);
      border-top: 1px solid var(--color-border-subtle);
    }

    .calendar-settings__section-title {
      font-family: var(--font-display);
      font-size: var(--text-sm);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-secondary);
      margin: 0 0 var(--ma-breath) 0;
      text-transform: uppercase;
      letter-spacing: var(--tracking-wider);
    }

    .calendar-settings__notification-toggles {
      display: flex;
      flex-direction: column;
      gap: var(--space-2);
    }

    .calendar-settings__toggle {
      display: flex;
      align-items: flex-start;
      gap: var(--space-3);
      padding: var(--space-2) 0;
      cursor: pointer;
    }

    .calendar-settings__toggle input[type="checkbox"] {
      width: 18px;
      height: 18px;
      margin: 2px 0 0 0;
      accent-color: var(--color-accent-primary);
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
      font-size: var(--text-sm);
      font-weight: var(--font-weight-medium);
      color: var(--color-text-primary);
    }

    .calendar-settings__toggle-desc {
      font-family: var(--font-body);
      font-size: var(--text-xs);
      color: var(--color-text-muted);
      line-height: 1.4;
    }

    .calendar-settings__btn--full {
      width: 100%;
      justify-content: center;
    }

    .calendar-settings__privacy {
      margin-top: var(--ma-breath);
      font-family: var(--font-body);
      font-size: var(--text-xs);
      color: var(--color-text-muted);
      text-align: center;
    }
`;

export function getCalendarProviderStyles(): string {
  return CALENDAR_PROVIDER_STYLES;
}
