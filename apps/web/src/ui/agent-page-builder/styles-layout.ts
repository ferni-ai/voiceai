/**
 * Layout, header, progress, form, and brand-color styles for Agent Page Builder.
 *
 * @module agent-page-builder/styles-layout
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { AgentBuilderCssTokens } from './types.js';

function getOverlayAndProgressStyles(tokens: AgentBuilderCssTokens): string {
  return `
  .page-builder-overlay {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal-backdrop);
    background: ${tokens.overlayBg};
    backdrop-filter: blur(8px);
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transition: opacity ${DURATION.NORMAL}ms ${EASING.DECELERATE};
  }

  .page-builder-overlay.visible {
    opacity: 1;
  }

  .page-builder {
    position: relative;
    width: 90vw;
    max-width: 640px;
    max-height: 85vh;
    background: var(--color-bg-elevated);
    border-radius: var(--radius-2xl);
    border: 1px solid var(--color-border-subtle);
    box-shadow: var(--shadow-2xl);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    transform: translateY(20px);
    opacity: 0;
    transition:
      transform ${DURATION.SLOW}ms ${EASING.SPRING},
      opacity ${DURATION.NORMAL}ms ${EASING.DECELERATE};
  }

  .page-builder-overlay.visible .page-builder {
    transform: translateY(0);
    opacity: 1;
  }

  .builder-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-lg);
    border-bottom: 1px solid var(--color-border-subtle);
  }

  .builder-title {
    font-size: var(--text-xl);
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .builder-close {
    width: 32px;
    height: 32px;
    border: none;
    background: transparent;
    border-radius: var(--radius-full);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-text-muted);
    transition: background ${DURATION.FAST}ms ${EASING.DECELERATE};
  }

  .builder-close:hover,
  .builder-close:focus-visible {
    background: var(--color-bg-secondary);
    color: var(--color-text-primary);
  }

  .builder-close:focus-visible {
    outline: 2px solid var(--color-accent-primary);
    outline-offset: 2px;
  }

  .builder-progress {
    display: flex;
    padding: var(--space-md) var(--space-lg);
    gap: var(--space-xs);
    background: var(--color-bg-secondary);
  }

  .progress-step {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2xs);
    cursor: pointer;
    padding: var(--space-sm);
    border-radius: var(--radius-lg);
    transition: background ${DURATION.FAST}ms ${EASING.DECELERATE};
  }

  .progress-step:hover {
    background: var(--color-bg-tertiary);
  }

  .progress-dot {
    width: 8px;
    height: 8px;
    border-radius: var(--radius-full);
    background: var(--color-border-medium);
    transition:
      background ${DURATION.NORMAL}ms ${EASING.DECELERATE},
      transform ${DURATION.NORMAL}ms ${EASING.SPRING};
  }

  .progress-step.active .progress-dot {
    background: var(--color-accent-primary);
    transform: scale(1.25);
  }

  .progress-step.completed .progress-dot {
    background: var(--color-semantic-success);
  }

  .progress-label {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    transition: color ${DURATION.FAST}ms ${EASING.DECELERATE};
  }

  .progress-step.active .progress-label {
    color: var(--color-text-primary);
    font-weight: 500;
  }
`;
}

function getFormAndColorStyles(tokens: AgentBuilderCssTokens): string {
  return `
  .builder-content {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-xl) var(--space-lg);
  }

  .step-header {
    margin-bottom: var(--space-lg);
  }

  .step-title {
    font-size: var(--text-lg);
    font-weight: 600;
    color: var(--color-text-primary);
    margin-bottom: var(--space-xs);
  }

  .step-description {
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  .form-group {
    margin-bottom: var(--space-lg);
  }

  .form-label {
    display: block;
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--color-text-primary);
    margin-bottom: var(--space-xs);
  }

  .form-input {
    width: 100%;
    padding: var(--space-sm) var(--space-md);
    font-size: var(--text-base);
    color: var(--color-text-primary);
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-lg);
    transition:
      border-color ${DURATION.FAST}ms ${EASING.DECELERATE},
      box-shadow ${DURATION.FAST}ms ${EASING.DECELERATE};
  }

  .form-input:focus {
    outline: none;
    border-color: var(--color-accent-primary);
    box-shadow: ${tokens.focusRing};
  }

  .form-input::placeholder {
    color: var(--color-text-dimmed);
  }

  .form-textarea {
    min-height: 80px;
    resize: vertical;
  }

  .form-hint {
    font-size: var(--text-xs);
    color: var(--color-text-muted);
    margin-top: var(--space-2xs);
  }

  .color-presets {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-sm);
    margin-bottom: var(--space-md);
  }

  .color-preset {
    width: 40px;
    height: 40px;
    border-radius: var(--radius-lg);
    border: 2px solid transparent;
    cursor: pointer;
    transition:
      transform ${DURATION.FAST}ms ${EASING.SPRING},
      border-color ${DURATION.FAST}ms ${EASING.DECELERATE};
  }

  .color-preset:hover {
    transform: scale(1.1);
  }

  .color-preset:focus-visible {
    outline: 2px solid var(--color-accent-primary);
    outline-offset: 2px;
  }

  .color-preset.selected {
    border-color: var(--color-text-primary);
  }

  .color-custom {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
  }

  .color-input {
    width: 48px;
    height: 48px;
    padding: 0;
    border: none;
    border-radius: var(--radius-lg);
    cursor: pointer;
  }
`;
}

export function getBuilderLayoutStyles(tokens: AgentBuilderCssTokens): string {
  return `${getOverlayAndProgressStyles(tokens)}${getFormAndColorStyles(tokens)}`;
}
