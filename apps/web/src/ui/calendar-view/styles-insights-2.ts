import { DURATION, EASING } from '../../config/animation-constants.js';

export const CALENDAR_INSIGHTS_STYLES_2 = `
      .calendar-view__metric-label {
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, #756a5e);
        text-transform: uppercase;
        letter-spacing: 0.03em;
      }

      .calendar-view__metric-trend {
        font-size: var(--text-xs, 0.75rem);
        margin-top: var(--space-1, 4px);
      }

      .calendar-view__metric-trend.positive {
        color: var(--color-ferni-on-surface);
      }

      .calendar-view__metric-trend.negative {
        color: var(--color-maya-text, #8a6153);
      }

      .calendar-view__weekly-chart {
        padding: var(--space-3, 12px);
        background: var(--color-background-secondary, rgba(44, 37, 32, 0.03));
        border-radius: var(--radius-lg, 12px);
      }

      .calendar-view__weekly-chart-title {
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-secondary, #a89b8c);
        margin-bottom: var(--space-3, 12px);
      }

      .calendar-view__chart-bars {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        height: 80px;
        gap: var(--space-1, 4px);
      }

      .calendar-view__chart-bar-container {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        height: 100%;
      }

      .calendar-view__chart-bar-track {
        flex: 1;
        width: 100%;
        display: flex;
        align-items: flex-end;
      }

      .calendar-view__chart-bar {
        width: 100%;
        background: var(--color-alex, #5a6b8a);
        border-radius: var(--radius-sm, 4px) var(--radius-sm, 4px) 0 0;
        transition: height ${DURATION.SLOW}ms ${EASING.STANDARD};
        opacity: 0.7;
      }

      .calendar-view__chart-bar.overloaded {
        background: var(--color-jordan, #c4856a);
      }

      .calendar-view__chart-bar-label {
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, #756a5e);
        margin-top: var(--space-1, 4px);
      }

      .calendar-view__patterns-section {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      .calendar-view__pattern-card {
        display: flex;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px);
        background: var(--color-background-secondary, rgba(44, 37, 32, 0.03));
        border-radius: var(--radius-lg, 12px);
        border-left: 3px solid var(--color-alex, #5a6b8a);
      }

      .calendar-view__pattern-card.warning {
        border-left-color: var(--color-jordan, #c4856a);
      }

      .calendar-view__pattern-card.critical {
        border-left-color: var(--color-maya, #a67a6a);
      }

      .calendar-view__pattern-content {
        flex: 1;
      }

      .calendar-view__pattern-title {
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary, #2c2520);
        margin-bottom: var(--space-1, 4px);
      }

      .calendar-view__pattern-description {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary, #a89b8c);
        line-height: 1.4;
      }

      .calendar-view__recovery-action {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px);
        background: var(--color-ferni-tint, rgba(74, 103, 65, 0.08));
        border-radius: var(--radius-lg, 12px);
        border: 1px solid var(--color-ferni, #4a6741);
      }

      .calendar-view__recovery-info {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
      }

      .calendar-view__recovery-icon {
        width: 36px;
        height: 36px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-ferni, #4a6741);
        border-radius: var(--radius-full, 9999px);
        color: white;
        flex-shrink: 0;
      }

      .calendar-view__recovery-icon svg {
        width: 18px;
        height: 18px;
      }

      .calendar-view__recovery-text h4 {
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary, #2c2520);
        margin: 0 0 var(--space-1, 4px);
      }

      .calendar-view__recovery-text p {
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, #756a5e);
        margin: 0;
      }
  `;
