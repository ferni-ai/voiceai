export const CALENDAR_CONTROL_STYLES_2 = `
      .calendar-view__month-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        padding: 0;
        background: transparent;
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-md, 8px);
        color: var(--color-text-secondary);
        cursor: pointer;
        transition: all var(--duration-fast) ease;
      }

      .calendar-view__month-btn:hover {
        background: var(--color-background-secondary);
        border-color: var(--color-border-medium);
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
        color: var(--color-text-primary);
      }

      .calendar-view__month-year {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted);
      }

      .calendar-view__grid-header {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 2px;
        padding: var(--space-2, 8px) 0;
        border-bottom: 1px solid var(--color-border-subtle);
      }

      .calendar-view__grid-header-cell {
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-muted);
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
        background: var(--color-background-primary);
        border-radius: var(--radius-sm, 4px);
        cursor: pointer;
        transition: all var(--duration-fast) ease;
      }

      .calendar-view__grid-cell:hover:not(.calendar-view__grid-cell--empty) {
        background: var(--color-background-secondary);
      }

      .calendar-view__grid-cell--empty {
        background: transparent;
        cursor: default;
      }

      .calendar-view__grid-cell--today {
        background: var(--color-alex-tint);
        border: 2px solid var(--color-alex);
      }

      .calendar-view__grid-cell--today .calendar-view__grid-day {
        color: var(--color-alex);
        font-weight: var(--font-weight-bold, 700);
      }

      .calendar-view__grid-cell--has-events .calendar-view__grid-day {
        font-weight: var(--font-weight-semibold, 600);
      }

      .calendar-view__grid-day {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-primary);
        line-height: 1;
      }

      .calendar-view__grid-dot {
        width: 6px;
        height: 6px;
        border-radius: 50%;
        background: var(--color-alex);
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
        color: var(--color-alex);
        background: transparent;
        border: 1px solid var(--color-alex);
        border-radius: var(--radius-full, 999px);
        cursor: pointer;
        transition: all var(--duration-fast) ease;
      }

      .calendar-view__today-btn:hover {
        background: var(--color-alex-tint);
      }
  `;
