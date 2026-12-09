import { DURATION, EASING } from '../../config/animation-constants.js';

export const CALENDAR_PRACTICE_STYLES = `
      .calendar-view__practice {
        display: flex;
        flex-direction: column;
        gap: var(--space-4, 16px);
      }

      .calendar-view__practice-persona {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        padding: var(--space-2, 8px) 0;
      }

      .calendar-view__practice-persona-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
      }

      .calendar-view__practice-persona-name {
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-muted, #756a5e);
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .calendar-view__practice-week {
        display: flex;
        gap: var(--space-2, 8px);
        overflow-x: auto;
        padding: var(--space-2, 8px) 0;
        scrollbar-width: none; scroll-snap-type: x proximity;
      }

      .calendar-view__practice-day {
        flex: 1;
        min-width: 76px; scroll-snap-align: start;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-1, 4px);
        padding: var(--space-3, 12px) var(--space-2, 8px);
        background: var(--color-background-secondary, rgba(44, 37, 32, 0.03));
        border-radius: var(--radius-lg, 12px);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .calendar-view__practice-day:hover {
        background: var(--color-background-tertiary, rgba(44, 37, 32, 0.08));
      }

      .calendar-view__practice-day--today {
        background: var(--color-jordan-tint, rgba(196, 133, 106, 0.15));
        border: 2px solid var(--color-jordan, #c4856a);
      }

      .calendar-view__practice-day-name {
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-muted, #756a5e);
        text-transform: uppercase;
      }

      .calendar-view__practice-day--today .calendar-view__practice-day-name {
        color: color-mix(in srgb, var(--color-jordan, #c4856a) 70%, black);
      }

      .calendar-view__practice-day-num {
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary, #2c2520);
      }

      .calendar-view__practice-day--today .calendar-view__practice-day-num {
        color: color-mix(in srgb, var(--color-jordan, #c4856a) 70%, black);
        font-weight: var(--font-weight-bold, 700);
      }
      [data-theme="midnight"] .calendar-view__practice-day--today .calendar-view__practice-day-name,
      [data-theme="midnight"] .calendar-view__practice-day--today .calendar-view__practice-day-num { color: var(--color-text-primary); }

      .calendar-view__practice-day-indicators {
        display: flex;
        gap: 3px;
        min-height: 6px;
      }

      .calendar-view__practice-indicator {
        width: 6px;
        height: 6px;
        border-radius: 50%;
      }

      .calendar-view__practice-indicator--event {
        background: var(--color-jordan, #c4856a);
      }

      .calendar-view__practice-indicator--task {
        background: var(--color-ferni, #4a6741);
      }

      .calendar-view__practice-indicator--reminder {
        background: var(--color-nayan, #b8956a);
      }

      .calendar-view__practice-indicator--habit {
        background: var(--color-maya, #a67a6a);
      }

      .calendar-view__practice-day-insight {
        font-size: var(--text-2xs, 0.6875rem);
        color: var(--color-text-muted, #756a5e);
        text-align: center; line-height: 1.25;
        display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 100%;
      }

      .calendar-view__practice-today {
        display: flex;
        flex-direction: column;
        gap: var(--space-4, 16px);
      }

      .calendar-view__practice-section {
        background: var(--color-background-elevated, white);
        border-radius: var(--radius-lg, 12px);
        padding: var(--space-3, 12px);
        box-shadow: var(--shadow-sm, 0 1px 2px rgba(0, 0, 0, 0.05));
      }

      .calendar-view__practice-section-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: var(--space-3, 12px);
      }

      .calendar-view__practice-section-eyebrow {
        font-size: var(--text-2xs, 0.6875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-muted, #756a5e);
        text-transform: uppercase;
        letter-spacing: 0.08em;
      }

      .calendar-view__practice-section-count {
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, #756a5e);
      }

      .calendar-view__practice-clear {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        padding: var(--space-4, 16px);
        background: var(--color-ferni-tint, rgba(74, 103, 65, 0.08));
        border-radius: var(--radius-lg, 12px);
      }

      .calendar-view__practice-clear-icon {
        width: 32px;
        height: 32px;
        color: var(--color-ferni-on-surface);
      }

      .calendar-view__practice-clear-icon svg {
        width: 100%;
        height: 100%;
      }

      .calendar-view__practice-clear-text {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .calendar-view__practice-clear-text strong {
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary, #2c2520);
      }

      .calendar-view__practice-clear-text span {
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, #756a5e);
      }

      .calendar-view__practice-event {
        display: flex;
        gap: var(--space-3, 12px);
        padding: var(--space-2, 8px) 0;
        border-bottom: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.05));
      }

      .calendar-view__practice-event:last-child {
        border-bottom: none;
        padding-bottom: 0;
      }

      .calendar-view__practice-event-time {
        min-width: 48px;
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-jordan-text, #9c5a3e);
      }

      .calendar-view__practice-event-content {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .calendar-view__practice-event-title {
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary, #2c2520);
      }

      .calendar-view__practice-event-location {
        display: flex;
        align-items: center;
        gap: 4px;
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, #756a5e);
      }

      .calendar-view__practice-event-location svg {
        width: 12px;
        height: 12px;
      }

      .calendar-view__practice-event-insight {
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-secondary, #a89b8c);
        font-style: italic;
        padding-top: 4px;
      }`;
