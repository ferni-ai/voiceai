import { DURATION, EASING } from '../../config/animation-constants.js';

export const ROADMAP_RECOMMENDATIONS_STYLES = `
      .roadmap-panel__suggest-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-3, 12px);
        width: 100%;
        padding: var(--space-4, 16px) var(--space-5, 20px);
        margin-top: var(--space-6, 24px);
        background: linear-gradient(135deg,
          var(--color-accent-primary) 0%,
          var(--color-accent-hover) 100%);
        border: none;
        border-radius: var(--radius-lg, 12px);
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-base, 1rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-on-accent);
        cursor: pointer;
        transition: all ${DURATION.MODERATE}ms ${EASING.SPRING};
        box-shadow: var(--shadow-md);
      }

      .roadmap-panel__suggest-btn:hover:not(:disabled) {
        transform: translateY(-2px);
        box-shadow: var(--shadow-lg);
      }

      .roadmap-panel__suggest-btn:active:not(:disabled) {
        transform: translateY(0);
      }

      .roadmap-panel__suggest-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
        background: var(--color-text-muted);
      }

      .roadmap-panel__suggest-icon {
        font-size: var(--text-xl);
        line-height: 1;
      }

      .roadmap-panel__suggest-text {
        flex: 1;
        text-align: left;
      }

      .roadmap-panel__suggest-cost {
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-normal, 400);
        opacity: 0.85;
        background: var(--color-tonal-surface3-background);
        padding: var(--space-1, 4px) var(--space-2, 8px);
        border-radius: var(--radius-full, 9999px);
      }

      .roadmap-panel__recommendations {
        margin-top: var(--space-6, 24px);
        padding: var(--space-5, 20px);
        background: linear-gradient(135deg,
          var(--color-accent-glow) 0%,
          var(--color-semantic-success-glow) 100%);
        border-radius: var(--radius-lg, 12px);
        border: 1px solid var(--color-accent-subtle);
      }

      .roadmap-panel__recommendations-header {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        margin-bottom: var(--space-1, 4px);
      }

      .roadmap-panel__recommendations-icon {
        font-size: var(--text-lg);
        line-height: 1;
      }

      .roadmap-panel__recommendations-title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-base, 1rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
      }

      .roadmap-panel__recommendations-subtitle {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
        margin: 0 0 var(--space-4, 16px) 0;
      }

      .roadmap-panel__recommendations-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-3, 12px);
      }

      .roadmap-recommendation {
        display: flex;
        align-items: flex-start;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px);
        background: var(--color-background-primary);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-md, 8px);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
        text-align: left;
        width: 100%;
        position: relative;
      }

      .roadmap-recommendation:hover {
        border-color: var(--color-accent-primary);
        box-shadow: var(--shadow-md);
        transform: translateY(-1px);
      }

      .roadmap-recommendation__badge {
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-accent-glow);
        border-radius: var(--radius-full, 9999px);
        flex-shrink: 0;
        color: var(--color-accent-text);
      }

      .roadmap-recommendation__badge svg {
        width: 16px;
        height: 16px;
      }

      .roadmap-recommendation__content {
        flex: 1;
        min-width: 0;
      }

      .roadmap-recommendation__header {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        margin-bottom: var(--space-1, 4px);
      }

      .roadmap-recommendation__icon {
        width: 16px;
        height: 16px;
        flex-shrink: 0;
        color: var(--color-accent-primary);
      }

      .roadmap-recommendation__icon svg {
        width: 100%;
        height: 100%;
      }

      .roadmap-recommendation__headline {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
      }

      .roadmap-recommendation__reason {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
        margin: 0 0 var(--space-2, 8px) 0;
        font-style: italic;
      }

      .roadmap-recommendation__meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-2, 8px);
      }

      .roadmap-recommendation__stage {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        padding: var(--space-1, 4px) var(--space-2, 8px);
        border-radius: var(--radius-full, 9999px);
      }

      .roadmap-recommendation__cta {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-accent-primary);
      }

      .roadmap-recommendation__dismiss {
        position: absolute;
        top: var(--space-2, 8px);
        right: var(--space-2, 8px);
        width: 20px;
        height: 20px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: transparent;
        border: none;
        border-radius: var(--radius-full, 9999px);
        font-size: var(--text-sm);
        color: var(--color-text-muted);
        cursor: pointer;
        opacity: 0;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .roadmap-recommendation:hover .roadmap-recommendation__dismiss {
        opacity: 1;
      }

      .roadmap-recommendation__dismiss:hover {
        background: var(--color-semantic-error-glow);
        color: var(--color-semantic-error);
      }`;
