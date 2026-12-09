export const CALENDAR_CONTROL_STYLES_2 = `
      .calendar-view__month-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        padding: 0;
        background: transparent;
        border: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.1));
        border-radius: var(--radius-md, 8px);
        color: var(--color-text-secondary, #a89b8c);
        cursor: pointer;
        transition: all var(--duration-fast, 150ms) ease;
      }

      .calendar-view__month-btn:hover {
        background: var(--color-background-secondary, rgba(44, 37, 32, 0.05));
        border-color: var(--color-border-medium, rgba(44, 37, 32, 0.2));
      }

      .calendar-view__month-btn svg {
        width: 18px;
        height: 18px;
      }

      .calendar-view__month-label {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
      }

      .calendar-view__month-name {
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary, #2c2520);
      }

      .calendar-view__month-year {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted, #756a5e);
      }

      .calendar-view__grid-header {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 2px;
        padding: var(--space-2, 8px) 0;
        border-bottom: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.05));
      }

      .calendar-view__grid-header-cell {
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-muted, #756a5e);
        text-align: center;
        text-transform: uppercase;
        padding: var(--space-1, 4px);
      }

      .calendar-view__grid {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 2px;
      }

      .calendar-view__grid-cell {
        position: relative;
        aspect-ratio: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        padding: var(--space-1, 4px);
        background: var(--color-background-primary, #fffdfb);
        border-radius: var(--radius-sm, 4px);
        cursor: pointer;
        transition: all var(--duration-fast, 150ms) ease;
      }

      .calendar-view__grid-cell:hover:not(.calendar-view__grid-cell--empty) {
        background: var(--color-background-secondary, rgba(44, 37, 32, 0.05));
      }

      .calendar-view__grid-cell--empty {
        background: transparent;
        cursor: default;
      }

      .calendar-view__grid-cell--today {
        background: var(--color-alex-tint, rgba(90, 107, 138, 0.15));
        border: 2px solid var(--color-alex, #5a6b8a);
      }

      .calendar-view__grid-cell--today .calendar-view__grid-day {
        color: var(--color-alex, #5a6b8a);
        font-weight: var(--font-weight-bold, 700);
      }

      .calendar-view__grid-cell--has-events .calendar-view__grid-day {
        font-weight: var(--font-weight-semibold, 600);
      }

      .calendar-view__grid-day {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-primary, #2c2520);
        line-height: 1;
      }

      .calendar-view__grid-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--color-alex, #5a6b8a);
      }

      .calendar-view__month-footer {
        display: flex;
        justify-content: center;
        padding: var(--space-2, 8px) 0;
      }

      .calendar-view__today-btn {
        padding: var(--space-2, 8px) var(--space-4, 16px);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-alex, #5a6b8a);
        background: transparent;
        border: 1px solid var(--color-alex, #5a6b8a);
        border-radius: var(--radius-full, 999px);
        cursor: pointer;
        transition: all var(--duration-fast, 150ms) ease;
      }

      .calendar-view__today-btn:hover {
        background: var(--color-alex-tint, rgba(90, 107, 138, 0.1));
      }
  `;
