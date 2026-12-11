export const CALENDAR_THEME_STYLES = `
      [data-theme="midnight"] .calendar-view__wrapper {
        background: var(--color-background-elevated);
      }

      [data-theme="midnight"] .calendar-view__header,
      [data-theme="midnight"] .calendar-view__tabs,
      [data-theme="midnight"] .calendar-view__footer {
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .calendar-view__title,
      [data-theme="midnight"] .calendar-view__event-title,
      [data-theme="midnight"] .calendar-view__event-start,
      [data-theme="midnight"] .calendar-view__summary-text strong,
      [data-theme="midnight"] .calendar-view__day-num,
      [data-theme="midnight"] .calendar-view__disconnected h3,
      [data-theme="midnight"] .calendar-view__mini-title {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .calendar-view__date,
      [data-theme="midnight"] .calendar-view__event-end,
      [data-theme="midnight"] .calendar-view__event-duration,
      [data-theme="midnight"] .calendar-view__event-location,
      [data-theme="midnight"] .calendar-view__summary-text span,
      [data-theme="midnight"] .calendar-view__day-empty,
      [data-theme="midnight"] .calendar-view__day-more,
      [data-theme="midnight"] .calendar-view__empty p,
      [data-theme="midnight"] .calendar-view__loading p,
      [data-theme="midnight"] .calendar-view__error p,
      [data-theme="midnight"] .calendar-view__disconnected p,
      [data-theme="midnight"] .calendar-view__footer-hint {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .calendar-view__close {
        background: var(--color-background-tertiary);
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .calendar-view__close:hover {
        background: var(--color-background-secondary);
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .calendar-view__tab {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .calendar-view__tab:hover {
        background: var(--color-background-tertiary);
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .calendar-view__tab--active {
        background: var(--color-alex-tint);
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .calendar-view__summary {
        background: var(--color-background-tertiary);
      }

      [data-theme="midnight"] .calendar-view__event,
      [data-theme="midnight"] .calendar-view__day {
        background: var(--color-background-tertiary);
      }

      [data-theme="midnight"] .calendar-view__event:hover {
        background: var(--color-background-secondary);
      }

      [data-theme="midnight"] .calendar-view__day--today {
        background: var(--color-alex-tint);
        border-color: var(--color-alex-light);
      }

      [data-theme="midnight"] .calendar-view__mini-event {
        background: var(--color-alex-tint);
      }

      [data-theme="midnight"] .calendar-view__spinner {
        border-color: var(--color-border-subtle);
        border-top-color: var(--color-alex-light);
      }

      [data-theme="midnight"] .calendar-view__btn--primary {
        background: var(--color-alex-light);
        color: var(--color-text-on-accent);
      }

      [data-theme="midnight"] .calendar-view__btn--secondary {
        background: var(--color-background-tertiary);
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .calendar-view__provider-btn {
        background: var(--color-background-tertiary);
        border-color: var(--color-border-subtle);
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .calendar-view__provider-btn:hover {
        background: var(--color-background-secondary);
        border-color: var(--color-alex-light);
      }

      [data-theme="midnight"] .calendar-view__settings-link {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .calendar-view__settings-link:hover {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .calendar-view__month-name {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .calendar-view__month-year {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .calendar-view__month-btn {
        border-color: var(--color-border-subtle);
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .calendar-view__month-btn:hover {
        background: var(--color-background-tertiary);
        border-color: var(--color-alex-light);
      }

      [data-theme="midnight"] .calendar-view__grid-header-cell {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .calendar-view__grid-cell {
        background: var(--color-background-tertiary);
      }

      [data-theme="midnight"] .calendar-view__grid-cell:hover:not(.calendar-view__grid-cell--empty) {
        background: var(--color-background-secondary);
      }

      [data-theme="midnight"] .calendar-view__grid-cell--empty {
        background: transparent;
      }

      [data-theme="midnight"] .calendar-view__grid-cell--today {
        background: var(--color-alex-tint);
        border-color: var(--color-alex-light);
      }

      [data-theme="midnight"] .calendar-view__grid-day {
        color: var(--color-text-primary);
      }

      [data-theme="midnight"] .calendar-view__grid-cell--today .calendar-view__grid-day {
        color: var(--color-alex-light);
      }

      [data-theme="midnight"] .calendar-view__today-btn {
        border-color: var(--color-alex-light);
        color: var(--color-alex-light);
      }

      [data-theme="midnight"] .calendar-view__today-btn:hover {
        background: var(--color-alex-tint);
      }

      [data-theme="midnight"] .calendar-view__sync-status {
        background: var(--color-background-tertiary);
        border-color: var(--color-border-subtle);
      }

      [data-theme="midnight"] .calendar-view__sync-status--connected {
        background: var(--color-alex-tint);
      }

      [data-theme="midnight"] .calendar-view__sync-info {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .calendar-view__sync-hint {
        color: var(--color-text-muted);
      }

      [data-theme="midnight"] .calendar-view__sync-toggle {
        color: var(--color-text-secondary);
      }

      [data-theme="midnight"] .calendar-view__sync-toggle input[type="checkbox"] {
        background: var(--color-background-secondary);
      }

      [data-theme="midnight"] .calendar-view__sync-toggle input[type="checkbox"]:checked {
        background: var(--color-alex-light);
      }

      [data-theme="midnight"] .calendar-view__sync-btn {
        border-color: var(--color-alex-light);
        color: var(--color-alex-light);
      }

      [data-theme="midnight"] .calendar-view__sync-btn:hover {
        background: var(--color-alex-tint);
      }`;
