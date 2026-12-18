import { DURATION, EASING } from '../../config/animation-constants.js';

export const ROADMAP_VOTING_STYLES = `
      .roadmap-detail__vote {
        display: flex;
        flex-direction: column;
        gap: var(--space-4, 16px);
        padding: var(--space-5, 20px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-xl, 16px);
        border: 1px solid var(--color-border-subtle);
      }

      .roadmap-detail__seed-stats {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding-bottom: var(--space-3, 12px);
        border-bottom: 1px solid var(--color-border-subtle);
      }

      .roadmap-detail__seed-total {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
      }

      .roadmap-detail__seed-total-icon {
        font-size: var(--text-2xl);
        line-height: 1;
      }

      .roadmap-detail__seed-total-count {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-accent-primary);
      }

      .roadmap-detail__seed-total-label {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted);
      }

      .roadmap-detail__seed-gardeners {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
      }

      .roadmap-detail__your-seeds {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        padding: var(--space-3, 12px);
        background: var(--color-accent-subtle);
        border-radius: var(--radius-md, 8px);
      }

      .roadmap-detail__your-seeds-label {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary);
      }

      .roadmap-detail__your-seeds-count {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-base, 1rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-accent-primary);
      }

      .roadmap-detail__seed-actions {
        display: flex;
        gap: var(--space-3, 12px);
      }

      .roadmap-detail__seed-btn {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        padding: var(--space-3, 12px) var(--space-4, 16px);
        background: var(--color-background-elevated);
        border: 2px solid var(--color-border-medium);
        border-radius: var(--radius-lg, 12px);
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        cursor: pointer;
        transition: all ${DURATION.MODERATE}ms ${EASING.SPRING};
      }

      .roadmap-detail__seed-btn:hover:not(:disabled) {
        transform: translateY(-2px);
        box-shadow: var(--shadow-md);
      }

      .roadmap-detail__seed-btn:active:not(:disabled) {
        transform: translateY(0);
      }

      .roadmap-detail__seed-btn:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 2px;
      }

      .roadmap-detail__seed-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }

      .roadmap-detail__seed-btn--add {
        background: var(--color-accent-primary);
        border-color: var(--color-accent-primary);
        color: var(--color-text-on-accent);
      }

      .roadmap-detail__seed-btn--add:hover:not(:disabled) {
        background: var(--color-accent-hover);
        border-color: var(--color-accent-hover);
      }

      .roadmap-detail__seed-btn--remove {
        background: transparent;
        border-color: var(--color-border-medium);
        color: var(--color-text-secondary);
      }

      .roadmap-detail__seed-btn--remove:hover:not(:disabled) {
        border-color: var(--color-semantic-error);
        color: var(--color-semantic-error);
      }

      .roadmap-detail__seed-btn-icon {
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-bold, 700);
        line-height: 1;
      }

      .roadmap-detail__vote-hint {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted);
        text-align: center;
        margin: 0;
        font-style: italic;
      }

      .roadmap-detail__vote-hint--empty {
        color: var(--color-semantic-warning);
      }`;
