import { DURATION, EASING } from '../../config/animation-constants.js';

export const ROADMAP_STATUS_STYLES = `
      .roadmap-panel__streak-progress {
        display: flex;
        align-items: center;
        gap: var(--space-1, 4px);
        padding: var(--space-2, 8px) var(--space-3, 12px);
        background: var(--color-semantic-warning-tint);
        border-radius: var(--radius-full, 9999px);
        flex-shrink: 0;
        cursor: default;
      }

      .roadmap-panel__streak-progress--inactive {
        filter: saturate(0.4);
      }

      .roadmap-panel__streak-icon {
        font-size: var(--text-sm);
        line-height: 1;
      }

      .roadmap-panel__streak-count {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-semantic-warning);
      }

      .roadmap-panel__streak-text {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-secondary);
      }

      .roadmap-panel__streak-bar {
        width: 40px;
        height: 4px;
        background: var(--color-background-secondary);
        border-radius: var(--radius-full, 9999px);
        overflow: hidden;
      }

      .roadmap-panel__streak-bar-fill {
        height: 100%;
        background: linear-gradient(90deg, var(--color-semantic-warning), var(--color-natural-warm-amber));
        border-radius: var(--radius-full, 9999px);
        transition: width ${DURATION.NORMAL}ms ${EASING.SPRING};
      }

      .roadmap-panel__streak-next {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-muted);
        cursor: help;
      }

      .roadmap-panel__streak-complete {
        font-size: var(--text-xs);
        color: var(--color-semantic-success);
      }

      .roadmap-panel__seeds-tooltip {
        position: absolute;
        z-index: var(--z-docked);
        min-width: min(240px, 100%);
        padding: var(--space-4, 16px);
        background: var(--color-background-elevated);
        border-radius: var(--radius-lg, 12px);
        box-shadow: var(--shadow-lg);
        border: 1px solid var(--color-border-subtle);
        animation: tooltipFadeIn ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      @keyframes tooltipFadeIn {
        from {
          opacity: 0;
          transform: translateY(-8px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }

      .roadmap-panel__seeds-tooltip-arrow {
        position: absolute;
        top: -8px;
        left: 50%;
        transform: translateX(-50%);
        width: 0;
        height: 0;
        border-left: 8px solid transparent;
        border-right: 8px solid transparent;
        border-bottom: 8px solid var(--color-background-elevated);
      }

      .roadmap-panel__seeds-tooltip-title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-3, 12px) 0;
      }

      .roadmap-panel__seeds-tooltip-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      .roadmap-panel__seeds-tooltip-list li {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-secondary);
      }

      .roadmap-panel__seeds-tooltip-icon {
        font-size: var(--text-sm);
        line-height: 1;
        width: 20px;
        text-align: center;
      }

      .roadmap-panel__seeds-tooltip-note {
        margin: var(--space-3, 12px) 0 0 0;
        padding-top: var(--space-3, 12px);
        border-top: 1px solid var(--color-border-subtle);
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
        font-style: italic;
      }

      .roadmap-panel__loading {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--space-12, 48px);
        gap: var(--space-4, 16px);
      }

      .roadmap-panel__loading-icon {
        font-size: var(--text-5xl);
        animation: seedPulse ${DURATION.GLACIAL}ms ${EASING.SPRING} infinite;
      }

      @keyframes seedPulse {
        0%, 100% { transform: scale(1); opacity: 1; }
        50% { transform: scale(1.1); opacity: 0.8; }
      }

      .roadmap-panel__loading-text {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-base, 1rem);
        color: var(--color-text-secondary);
        margin: 0;
      }

      .roadmap-panel__body {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-5, 20px) var(--space-6, 24px);
      }

      .roadmap-panel__intro {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-base, 1rem);
        color: var(--color-text-secondary);
        line-height: 1.6;
        margin: 0 0 var(--space-5, 20px) 0;
      }`;
