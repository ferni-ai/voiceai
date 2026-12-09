export const CALENDAR_THEME_STYLES_2 = `
      @media (max-width: 640px) {
        .calendar-view__week {
          grid-template-columns: repeat(7, 1fr);
          gap: 4px;
        }

        .calendar-view__day {
          min-height: 80px;
          padding: 4px;
        }

        .calendar-view__day-num {
          font-size: var(--text-base, 1rem);
        }

        .calendar-view__mini-event {
          display: none;
        }

        .calendar-view__day-content::after {
          content: attr(data-count);
        }

        .calendar-view__grid-cell {
          aspect-ratio: 1;
        }

        .calendar-view__grid-day {
          font-size: var(--text-xs, 0.75rem);
        }

        .calendar-view__grid-dot {
          width: 4px;
          height: 4px;
        }

        .calendar-view__month-name {
          font-size: var(--text-base, 1rem);
        }
      }

      .calendar-view__practice--loading {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 300px;
      }

      .calendar-view__practice-loading {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-md, 1rem);
        color: var(--color-text-secondary, #9ca3af);
      }

      .calendar-view__practice-loading-spinner {
        width: 32px;
        height: 32px;
        border: 3px solid var(--color-border-subtle, rgba(255,255,255,0.1));
        border-top-color: var(--color-jordan, #c4856a);
        border-radius: 50%;
        animation: calendar-spin 1s linear infinite;
      }

      .calendar-view__practice-insights {
        margin-top: var(--space-lg, 1.5rem);
        padding-top: var(--space-lg, 1.5rem);
        border-top: 1px solid var(--color-border-subtle, rgba(255,255,255,0.1));
      }

      @media (prefers-reduced-motion: reduce) {
        .calendar-view,
        .calendar-view__wrapper,
        .calendar-view__close,
        .calendar-view__tab,
        .calendar-view__event,
        .calendar-view__btn {
          transition: none;
        }

        .calendar-view__spinner,
        .calendar-view__practice-loading-spinner {
          animation: none;
        }
      }
  `;
