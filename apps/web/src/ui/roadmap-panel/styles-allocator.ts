import { DURATION, EASING } from '../../config/animation-constants.js';

export const ROADMAP_ALLOCATOR_STYLES = `
      .roadmap-detail__allocator {
        display: flex;
        flex-direction: column;
        gap: var(--space-3, 12px);
        padding: var(--space-4, 16px);
        background: var(--color-background-elevated);
        border-radius: var(--radius-lg, 12px);
        border: 1px solid var(--color-border-subtle);
      }

      .roadmap-detail__allocator-label {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-secondary);
        text-align: center;
      }

      .roadmap-detail__slider-row {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
      }

      .roadmap-detail__slider-btn {
        width: 36px;
        height: 36px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-background-tertiary);
        border: none;
        border-radius: var(--radius-full, 9999px);
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-text-secondary);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
        flex-shrink: 0;
      }

      .roadmap-detail__slider-btn:hover {
        background: var(--color-accent-subtle);
        color: var(--color-accent-primary);
        transform: scale(1.1);
      }

      .roadmap-detail__slider-btn:active {
        transform: scale(0.95);
      }

      .roadmap-detail__slider-container {
        flex: 1;
        position: relative;
        height: 8px;
      }

      .roadmap-detail__slider {
        -webkit-appearance: none;
        appearance: none;
        width: 100%;
        height: 8px;
        background: var(--color-background-tertiary);
        border-radius: var(--radius-full, 9999px);
        outline: none;
        cursor: pointer;
        position: relative;
        --slider-percent: 0%;
      }

      .roadmap-detail__slider::before {
        content: '';
        position: absolute;
        left: 0;
        top: 0;
        height: 100%;
        width: var(--slider-percent);
        background: var(--color-accent-primary);
        border-radius: var(--radius-full, 9999px);
        pointer-events: none;
      }

      .roadmap-detail__slider::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: 24px;
        height: 24px;
        background: var(--color-accent-primary);
        border-radius: var(--radius-full, 9999px);
        cursor: grab;
        box-shadow: var(--shadow-md);
        transition: transform ${DURATION.FAST}ms ${EASING.SPRING};
        position: relative;
        z-index: var(--z-docked);
      }

      .roadmap-detail__slider::-webkit-slider-thumb:hover {
        transform: scale(1.15);
      }

      .roadmap-detail__slider::-webkit-slider-thumb:active {
        cursor: grabbing;
        transform: scale(1.1);
      }

      .roadmap-detail__slider::-moz-range-thumb {
        width: 24px;
        height: 24px;
        background: var(--color-accent-primary);
        border: none;
        border-radius: var(--radius-full, 9999px);
        cursor: grab;
        box-shadow: var(--shadow-md);
      }

      .roadmap-detail__slider-value {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
      }

      .roadmap-detail__slider-seeds {
        font-size: var(--text-xl);
        line-height: 1;
      }

      .roadmap-detail__slider-count {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-2xl, 1.5rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-accent-primary);
      }

      .roadmap-detail__slider-label {
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted);
      }

      .roadmap-detail__plant-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        padding: var(--space-4, 16px) var(--space-6, 24px);
        background: var(--color-accent-primary);
        border: none;
        border-radius: var(--radius-full, 9999px);
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-base, 1rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-on-accent);
        cursor: pointer;
        transition: all ${DURATION.MODERATE}ms ${EASING.SPRING};
        box-shadow: var(--shadow-md);
      }

      .roadmap-detail__plant-btn:hover:not(:disabled) {
        background: var(--color-accent-hover);
        transform: translateY(-2px);
        box-shadow: var(--shadow-lg);
      }

      .roadmap-detail__plant-btn:active:not(:disabled) {
        transform: translateY(0);
      }

      .roadmap-detail__plant-btn:disabled {
        opacity: 0.6;
        cursor: not-allowed;
      }

      .roadmap-detail__plant-btn-icon {
        font-size: var(--text-lg);
        line-height: 1;
      }

      .roadmap-detail__remove-btn {
        display: block;
        width: 100%;
        padding: var(--space-3, 12px);
        background: transparent;
        border: 1px solid var(--color-border-medium);
        border-radius: var(--radius-md, 8px);
        font-family: var(--font-body, Inter, sans-serif);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-muted);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
        text-align: center;
      }

      .roadmap-detail__remove-btn:hover:not(:disabled) {
        border-color: var(--color-semantic-error);
        color: var(--color-semantic-error);
        background: var(--color-semantic-error-glow);
      }

      .roadmap-detail__remove-btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }`;
