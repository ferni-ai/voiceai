export const CALENDAR_BASE_STYLES_2 = `
      .calendar-view__event-time {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        min-width: 60px;
        padding-right: var(--space-3, 12px);
        border-right: 2px solid var(--color-alex, #5a6b8a);
      }

      .calendar-view__event-start {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary, #2c2520);
      }

      .calendar-view__event-end {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, #756a5e);
      }

      .calendar-view__event-details {
        flex: 1;
      }

      .calendar-view__event-title {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary, #2c2520);
        margin: 0 0 var(--space-1, 4px);
      }

      .calendar-view__event-meta {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-3, 12px);
      }

      .calendar-view__event-duration,
      .calendar-view__event-location {
        display: flex;
        align-items: center;
        gap: 4px;
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, #756a5e);
      }

      .calendar-view__event-duration svg,
      .calendar-view__event-location svg {
        width: 12px;
        height: 12px;
      }

      .calendar-view__week {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: var(--space-2, 8px);
      }

      .calendar-view__day {
        background: var(--color-background-secondary, rgba(44, 37, 32, 0.03));
        border-radius: var(--radius-md, 8px);
        padding: var(--space-2, 8px);
        min-height: 100px;
      }

      .calendar-view__day--today {
        background: var(--color-alex-tint, rgba(90, 107, 138, 0.1));
        border: 1px solid var(--color-alex, #5a6b8a);
      }

      .calendar-view__day--busy {
        border-left: 3px solid var(--color-maya, #a67a6a);
      }

      .calendar-view__day--clear {
        opacity: 0.7;
      }

      .calendar-view__day-header {
        display: flex;
        flex-direction: column;
        align-items: center;
        margin-bottom: var(--space-2, 8px);
      }

      .calendar-view__day-name {
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-muted, #756a5e);
        text-transform: uppercase;
      }

      .calendar-view__day-num {
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary, #2c2520);
      }

      .calendar-view__day--today .calendar-view__day-num {
        color: var(--color-alex, #5a6b8a);
      }

      .calendar-view__day-content {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .calendar-view__day-empty {
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, #756a5e);
        text-align: center;
      }

      .calendar-view__mini-event {
        display: flex;
        flex-direction: column;
        padding: 2px 4px;
        background: var(--color-alex-tint, rgba(90, 107, 138, 0.2));
        border-radius: 4px;
        overflow: hidden;
      }

      .calendar-view__mini-time {
        font-size: 9px;
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-alex, #5a6b8a);
      }

      .calendar-view__mini-title {
        font-size: 10px;
        color: var(--color-text-primary, #2c2520);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }

      .calendar-view__day-more {
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, #756a5e);
        text-align: center;
        margin-top: 2px;
      }
  `;
