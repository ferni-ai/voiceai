import { DURATION, EASING } from '../../config/animation-constants.js';

export const ROADMAP_CARDS_STYLES = `
      .roadmap-panel__section {
        margin-bottom: var(--space-6, 24px);
      }

      .roadmap-panel__section:last-child {
        margin-bottom: 0;
      }

      .roadmap-panel__section-title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-accent-primary);
        margin: 0 0 var(--space-3, 12px) 0;
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
      }

      .roadmap-panel__section-title::before {
        content: '';
        width: 4px;
        height: 16px;
        background: var(--color-accent-primary);
        border-radius: 2px;
      }

      .roadmap-panel__grid {
        display: flex;
        flex-direction: column;
        gap: var(--space-3, 12px);
      }

      .roadmap-panel--visible .roadmap-card {
        animation: cardEntrance ${DURATION.SLOWEST}ms ${EASING.SPRING} backwards;
      }

      .roadmap-panel--visible .roadmap-card:nth-child(1) { animation-delay: ${DURATION.FASTER}ms; }
      .roadmap-panel--visible .roadmap-card:nth-child(2) { animation-delay: ${DURATION.FAST}ms; }
      .roadmap-panel--visible .roadmap-card:nth-child(3) { animation-delay: ${DURATION.NORMAL}ms; }
      .roadmap-panel--visible .roadmap-card:nth-child(4) { animation-delay: ${DURATION.STANDARD}ms; }
      .roadmap-panel--visible .roadmap-card:nth-child(5) { animation-delay: ${DURATION.SLOW}ms; }

      @keyframes cardEntrance {
        from {
          opacity: 0;
          transform: translateY(20px) scale(0.95);
        }
        to {
          opacity: 1;
          transform: translateY(0) scale(1);
        }
      }

      .roadmap-card {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
        padding: var(--space-4, 16px);
        background: var(--color-background-elevated);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-lg, 12px);
        cursor: pointer;
        transition: all ${DURATION.SLOW}ms ${EASING.SPRING};
        text-align: left;
        position: relative;
        overflow: hidden;
      }

      .roadmap-card:hover {
        border-color: var(--color-accent-primary);
        box-shadow: var(--shadow-lg);
        transform: translateY(-2px);
      }

      .roadmap-card:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 2px;
      }

      .roadmap-card__header {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        position: relative;
        z-index: var(--z-docked);
      }

      .roadmap-card__icon {
        width: 40px;
        height: 40px;
        padding: 8px;
        background: var(--color-accent-subtle);
        border-radius: var(--radius-lg, 12px);
        color: var(--color-accent-primary);
        transition: transform ${DURATION.FAST}ms ${EASING.SPRING};
      }

      .roadmap-card:hover .roadmap-card__icon {
        transform: scale(1.05);
      }

      .roadmap-card__icon svg {
        width: 100%;
        height: 100%;
      }

      .roadmap-card__stage {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        margin-left: auto;
        padding: 2px 8px;
        border-radius: var(--radius-full, 9999px);
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }

      .roadmap-card__stage-icon {
        width: 12px;
        height: 12px;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .roadmap-card__stage-icon svg {
        width: 100%;
        height: 100%;
      }

      .stage--seed {
        background: var(--color-background-tertiary);
        color: var(--color-text-muted);
      }

      .stage--sprout {
        background: var(--color-accent-subtle);
        color: var(--color-accent-primary);
      }

      .stage--bud {
        background: var(--color-semantic-warning-glow);
        color: var(--color-semantic-warning-text);
      }

      .stage--bloom {
        background: var(--color-semantic-success-glow);
        color: var(--color-semantic-success);
      }

      .roadmap-card__headline {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-base, 1rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
        line-height: 1.3;
        position: relative;
        z-index: var(--z-docked);
      }

      .roadmap-card__arrival {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
        margin: 0;
        position: relative;
        z-index: var(--z-docked);
      }

      .roadmap-card__interest {
        display: flex;
        align-items: center;
        gap: var(--space-1, 4px);
        margin-top: var(--space-1, 4px);
      }

      .roadmap-card__seed-indicator {
        font-size: var(--text-sm);
        line-height: 1;
        opacity: 0.6;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .roadmap-card__seed-indicator--voted {
        opacity: 1;
        animation: seedBounce ${DURATION.SLOWEST}ms ${EASING.SPRING};
      }

      @keyframes seedBounce {
        0% { transform: scale(1); }
        50% { transform: scale(1.3); }
        100% { transform: scale(1); }
      }

      .roadmap-card__count {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
      }

      .roadmap-card__chevron {
        position: absolute;
        right: var(--space-3, 12px);
        top: 50%;
        transform: translateY(-50%);
        width: 16px;
        height: 16px;
        color: var(--color-text-muted);
        opacity: 0;
        transition: opacity ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .roadmap-card__chevron svg {
        width: 100%;
        height: 100%;
      }

      .roadmap-card:hover .roadmap-card__chevron {
        opacity: 1;
      }`;
