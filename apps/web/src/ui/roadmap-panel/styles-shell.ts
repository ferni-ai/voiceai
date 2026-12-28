import { DURATION, EASING } from '../../config/animation-constants.js';

export const ROADMAP_SHELL_STYLES = `
      .roadmap-panel {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-4, 16px);
        pointer-events: none;
        opacity: 0;
        transition: opacity ${DURATION.MODERATE}ms ${EASING.STANDARD};
      }

      .roadmap-panel--visible {
        pointer-events: auto;
        opacity: 1;
      }

      .roadmap-panel__backdrop {
        position: absolute;
        inset: 0;
        background: var(--color-utility-backdrop);
      }

      .roadmap-panel__card {
        position: relative;
        width: 100%;
        max-width: clamp(420px, 90vw, 600px);
        max-height: 85vh;
        background: var(--color-background-elevated);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-xl, 20px);
        box-shadow: var(--shadow-2xl);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        transform: scale(0.9) translateY(40px);
        transition: transform ${DURATION.DRAMATIC}ms ${EASING.SPRING};
      }

      .roadmap-panel--visible .roadmap-panel__card {
        transform: scale(1) translateY(0);
      }

      .roadmap-panel__header {
        display: flex;
        align-items: flex-start;
        gap: var(--space-3, 12px);
        padding: var(--space-5, 20px) var(--space-6, 24px);
        border-bottom: 1px solid var(--color-border-subtle);
        flex-shrink: 0;
      }

      .roadmap-panel__header-content {
        flex: 1;
      }

      .roadmap-panel__eyebrow {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-accent-primary);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider, 0.1em);
        margin: 0 0 var(--space-1, 4px) 0;
        display: inline-flex;
        align-items: center;
        gap: var(--space-2, 8px);
      }

      .roadmap-panel__eyebrow-icon {
        width: 14px;
        height: 14px;
        color: var(--color-accent-primary);
      }

      .roadmap-panel__eyebrow-icon svg {
        width: 100%;
        height: 100%;
      }

      .roadmap-panel__title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-text-primary);
        margin: 0;
        line-height: 1.2;
      }

      .roadmap-panel__close,
      .roadmap-panel__back {
        width: 36px;
        height: 36px;
        padding: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-background-tertiary);
        border: none;
        border-radius: var(--radius-full, 9999px);
        color: var(--color-text-secondary);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
        flex-shrink: 0;
      }

      .roadmap-panel__close:hover,
      .roadmap-panel__back:hover {
        background: var(--color-background-secondary);
        color: var(--color-text-primary);
        transform: scale(1.05);
      }

      .roadmap-panel__close svg,
      .roadmap-panel__back svg {
        width: 18px;
        height: 18px;
      }

      .roadmap-panel__seed-balance {
        display: flex;
        align-items: center;
        gap: var(--space-1, 4px);
        padding: var(--space-2, 8px) var(--space-3, 12px);
        background: var(--color-accent-subtle);
        border-radius: var(--radius-full, 9999px);
        flex-shrink: 0;
        cursor: default;
      }

      .roadmap-panel__seed-icon {
        font-size: var(--text-base);
        line-height: 1;
      }

      .roadmap-panel__seed-count {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-accent-primary);
      }

      .roadmap-panel__seed-info-trigger {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 16px;
        height: 16px;
        font-size: var(--text-2xs);
        font-weight: 700;
        color: var(--color-text-secondary);
        background: var(--color-background-secondary);
        border-radius: 50%;
        cursor: help;
        margin-left: 2px;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .roadmap-panel__seed-info-trigger:hover {
        background: var(--color-accent-primary);
        color: var(--color-text-on-accent);
      }

      .roadmap-panel__header-stats {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        flex-shrink: 0;
      }

      .roadmap-panel__footer {
        padding: var(--space-4, 16px) var(--space-6, 24px);
        border-top: 1px solid var(--color-border-subtle);
        flex-shrink: 0;
      }

      .roadmap-panel__footer-text {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
        text-align: center;
        margin: 0;
        font-style: italic;
      }

      @media (max-width: 480px) {
        .roadmap-panel {
          padding: 0;
          align-items: flex-end;
        }

        .roadmap-panel__card {
          max-height: 90vh;
          border-radius: var(--radius-2xl, 24px) var(--radius-2xl, 24px) 0 0;
          transform: translateY(100%);
        }

        .roadmap-panel--visible .roadmap-panel__card {
          transform: translateY(0);
        }

        .roadmap-panel__header {
          padding: var(--space-4, 16px);
        }

        .roadmap-panel__body {
          padding: var(--space-4, 16px);
        }
      }

      @media (prefers-reduced-motion: reduce) {
        .roadmap-panel.roadmap-panel,
        .roadmap-panel .roadmap-panel__card,
        .roadmap-panel .roadmap-card {
          transition: none;
        }
      }`;
