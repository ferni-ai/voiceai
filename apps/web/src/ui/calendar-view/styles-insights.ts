import { DURATION, EASING } from '../../config/animation-constants.js';

export const CALENDAR_INSIGHTS_STYLES = `
      .calendar-view__footer {
        padding: var(--space-3, 12px) var(--space-5, 20px);
        border-top: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.05));
        text-align: center;
      }

      .calendar-view__footer-hint {
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, #756a5e);
        margin: 0;
      }

      .calendar-view__sync-status {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-3, 12px) var(--space-5, 20px);
        background: var(--color-background-secondary, #f5f1eb);
        border-top: 1px solid var(--color-border-subtle, rgba(44, 37, 32, 0.05));
      }

      .calendar-view__sync-status--connected {
        background: var(--color-alex-tint, rgba(90, 107, 138, 0.08));
      }

      .calendar-view__sync-info {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary, #5c524a);
      }

      .calendar-view__sync-dot {
        width: 8px;
        height: 8px;
        background: var(--color-alex, #5a6b8a);
        border-radius: 50%;
        animation: calendar-view-pulse 2s ease-in-out infinite;
      }

      @keyframes calendar-view-pulse {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.5; }
      }

      .calendar-view__sync-hint {
        color: var(--color-text-muted, #756a5e);
      }

      .calendar-view__sync-toggle {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary, #5c524a);
        cursor: pointer;
      }

      .calendar-view__sync-toggle input[type="checkbox"] {
        width: 36px;
        height: 20px;
        appearance: none;
        background: var(--color-background-tertiary, #e5e0d9);
        border-radius: var(--radius-full, 999px);
        position: relative;
        cursor: pointer;
        transition: background var(--duration-fast, 150ms) ease;
      }

      .calendar-view__sync-toggle input[type="checkbox"]::after {
        content: '';
        position: absolute;
        top: 2px;
        left: 2px;
        width: 16px;
        height: 16px;
        background: white;
        border-radius: 50%;
        box-shadow: var(--shadow-xs, 0 1px 3px rgba(0, 0, 0, 0.15));
        transition: transform var(--duration-fast, 150ms) ease;
      }

      .calendar-view__sync-toggle input[type="checkbox"]:checked {
        background: var(--color-alex, #5a6b8a);
      }

      .calendar-view__sync-toggle input[type="checkbox"]:checked::after {
        transform: translateX(16px);
      }

      .calendar-view__sync-btn {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        padding: var(--space-2, 8px) var(--space-3, 12px);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-alex, #5a6b8a);
        background: transparent;
        border: 1px solid var(--color-alex, #5a6b8a);
        border-radius: var(--radius-md, 8px);
        cursor: pointer;
        transition: all var(--duration-fast, 150ms) ease;
      }

      .calendar-view__sync-btn:hover {
        background: var(--color-alex-tint, rgba(90, 107, 138, 0.1));
      }

      .calendar-view__sync-btn svg {
        width: 16px;
        height: 16px;
      }

      .calendar-view__insights {
        display: flex;
        flex-direction: column;
        gap: var(--space-4, 16px);
      }

      .calendar-view__insights-loading {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--space-8, 32px);
        gap: var(--space-3, 12px);
      }

      .calendar-view__insights-loading p {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted, #756a5e);
      }

      .calendar-view__health-score {
        display: flex;
        align-items: center;
        gap: var(--space-4, 16px);
        padding: var(--space-4, 16px);
        background: var(--color-alex-tint, rgba(90, 107, 138, 0.08));
        border-radius: var(--radius-lg, 12px);
      }

      .calendar-view__health-score-circle {
        position: relative;
        width: 80px;
        height: 80px;
        flex-shrink: 0;
      }

      .calendar-view__health-score-circle svg {
        transform: rotate(-90deg);
      }

      .calendar-view__health-score-circle circle {
        fill: none;
        stroke-width: 8;
      }

      .calendar-view__health-score-bg {
        stroke: var(--color-border-subtle, rgba(44, 37, 32, 0.1));
      }

      .calendar-view__health-score-fill {
        stroke: var(--color-ferni, #4a6741);
        stroke-linecap: round;
        transition: stroke-dashoffset ${DURATION.SLOW}ms ${EASING.STANDARD};
      }

      .calendar-view__health-score-fill.warning {
        stroke: var(--color-jordan, #c4856a);
      }

      .calendar-view__health-score-fill.critical {
        stroke: var(--color-maya, #a67a6a);
      }

      .calendar-view__health-score-value {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-text-primary, #2c2520);
      }

      .calendar-view__health-score-details {
        flex: 1;
      }

      .calendar-view__health-score-label {
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-muted, #756a5e);
        margin-bottom: var(--space-1, 4px);
      }

      .calendar-view__health-score-insight {
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-primary, #2c2520);
        line-height: 1.5;
      }

      .calendar-view__metrics-grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: var(--space-3, 12px);
      }

      @media (min-width: 480px) {
        .calendar-view__metrics-grid {
          grid-template-columns: repeat(4, 1fr);
        }
      }

      .calendar-view__metric-card {
        padding: var(--space-3, 12px);
        background: var(--color-background-secondary, rgba(44, 37, 32, 0.03));
        border-radius: var(--radius-lg, 12px);
        text-align: center;
      }

      .calendar-view__metric-icon {
        width: 24px;
        height: 24px;
        margin: 0 auto var(--space-2, 8px);
        color: var(--color-alex, #5a6b8a);
      }

      .calendar-view__metric-icon svg {
        width: 100%;
        height: 100%;
      }

      .calendar-view__metric-value {
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-text-primary, #2c2520);
        margin-bottom: var(--space-1, 4px);
      }`;
