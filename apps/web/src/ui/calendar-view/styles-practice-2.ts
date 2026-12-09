import { DURATION, EASING } from '../../config/animation-constants.js';

export const CALENDAR_PRACTICE_STYLES_2 = `
      .calendar-view__practice-insight-persona {
        font-size: var(--text-2xs, 0.6875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-muted, #756a5e);
        text-transform: uppercase;
        letter-spacing: 0.05em;
        margin-right: 4px;
      }

      .calendar-view__practice-intention {
        display: flex;
        align-items: flex-start;
        gap: var(--space-3, 12px);
        padding: var(--space-2, 8px) 0;
      }

      .calendar-view__practice-intention-check {
        flex-shrink: 0;
        padding-top: 2px;
      }

      .calendar-view__practice-intention-check input[type="checkbox"] {
        width: 18px;
        height: 18px;
        border-radius: var(--radius-sm, 4px);
        border: 2px solid var(--color-border-medium, rgba(44, 37, 32, 0.2));
        background: transparent;
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
        appearance: none;
        -webkit-appearance: none;
      }

      .calendar-view__practice-intention-check input[type="checkbox"]:checked {
        background: var(--color-ferni, #4a6741);
        border-color: var(--color-ferni, #4a6741);
        position: relative;
      }

      .calendar-view__practice-intention-check input[type="checkbox"]:checked::after {
        content: '✓';
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        color: white;
        font-size: 12px;
        font-weight: bold;
      }

      .calendar-view__practice-intention-content {
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }

      .calendar-view__practice-intention-text {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-primary, #2c2520);
      }

      .calendar-view__practice-intention-insight {
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-secondary, #a89b8c);
        font-style: italic;
      }

      .calendar-view__practice-whisper {
        background: var(--color-maya-tint, rgba(166, 122, 106, 0.08));
        border-radius: var(--radius-lg, 12px);
        padding: var(--space-3, 12px);
        border-left: 3px solid var(--color-maya, #a67a6a);
      }

      .calendar-view__practice-whisper-persona {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        margin-bottom: var(--space-2, 8px);
      }

      .calendar-view__practice-whisper-persona span {
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-maya-text, #8a6153);
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .calendar-view__practice-whisper-text {
        margin: 0;
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary, #a89b8c);
        font-style: italic;
        line-height: 1.5;
      }

      .calendar-view__practice-stats {
        display: flex;
        justify-content: space-around;
        padding: var(--space-3, 12px) 0;
        border-top: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.05));
        margin-top: var(--space-2, 8px);
      }

      .calendar-view__practice-stat {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 2px;
      }

      .calendar-view__practice-stat-value {
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-text-primary, #2c2520);
      }

      .calendar-view__practice-stat-label {
        font-size: var(--text-2xs, 0.6875rem);
        color: var(--color-text-muted, #756a5e);
        text-transform: lowercase;
      }

      .calendar-view__practice-stats--empty {
        justify-content: center;
        text-align: center;
      }

      .calendar-view__practice-stats-empty-copy {
        margin: 0;
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted, #756a5e);
        line-height: 1.5;
        max-width: 28rem;
      }
  `;
