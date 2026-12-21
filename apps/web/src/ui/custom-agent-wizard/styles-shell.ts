/**
 * Custom Agent Wizard Shell & Responsive Styles (Design-Tokenized)
 *
 * @module custom-agent-wizard/styles-shell
 */

import { DURATION, EASING } from '../../config/animation-constants.js';

const WIZARD_SHELL_STYLES = `
    /* Wizard Overlay */
    .custom-agent-wizard-overlay {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      pointer-events: none;
      transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }

    .custom-agent-wizard-overlay.open {
      opacity: 1;
      pointer-events: auto;
    }

    .wizard-backdrop {
      position: absolute;
      inset: 0;
      background: var(--color-utility-backdrop);
    }

    /* Wizard Container */
    .wizard-container {
      position: relative;
      width: 90vw;
      max-width: clamp(504px, 90vw, 720px);
      max-height: 85vh;
      background: var(--color-bg-elevated);
      border-radius: var(--radius-2xl, 24px);
      box-shadow: var(--shadow-2xl);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transform: scale(0.95);
      transition: transform ${DURATION.NORMAL}ms ${EASING.SPRING};
    }

    .custom-agent-wizard-overlay.open .wizard-container {
      transform: scale(1);
    }

    /* Header */
    .wizard-header {
      padding: var(--space-lg, 24px);
      border-bottom: 1px solid var(--color-border-subtle);
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .wizard-progress {
      display: flex;
      gap: var(--space-md, 16px);
      align-items: center;
      position: relative;
      flex: 1;
    }

    .wizard-progress-step {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-xs, 4px);
      z-index: var(--z-docked);
    }

    .progress-dot {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: var(--color-border-medium);
      transition: all ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }

    .wizard-progress-step.active .progress-dot {
      background: var(--color-accent-primary);
      box-shadow: var(--shadow-glow);
    }

    .wizard-progress-step.completed .progress-dot {
      background: var(--color-accent-primary);
    }

    .progress-label {
      font-size: var(--text-2xs);
      color: var(--color-text-muted);
      white-space: nowrap;
    }

    .wizard-progress-step.active .progress-label {
      color: var(--color-text-primary);
    }

    .wizard-progress-bar {
      position: absolute;
      top: 6px;
      left: 6px;
      right: 6px;
      height: 2px;
      background: var(--color-border-subtle);
      z-index: var(--z-base);
    }

    .progress-bar-fill {
      height: 100%;
      background: var(--color-accent-primary);
      transition: width ${DURATION.SLOW}ms ${EASING.STANDARD};
    }

    .wizard-close {
      background: none;
      border: none;
      color: var(--color-text-muted);
      cursor: pointer;
      padding: var(--space-sm, 8px);
      border-radius: var(--radius-md, 8px);
      transition: all ${DURATION.FAST}ms;
    }

    .wizard-close:hover {
      background: var(--color-bg-tertiary);
      color: var(--color-text-primary);
    }

    /* Content */
    .wizard-content {
      flex: 1;
      overflow-y: auto;
      padding: var(--space-xl, 32px);
    }

    .wizard-step {
      animation: fadeIn ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }

    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(10px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .step-header {
      margin-bottom: var(--space-xl, 32px);
      text-align: center;
    }

    .step-title {
      font-size: var(--text-2xl);
      font-weight: 600;
      margin: 0 0 var(--space-xs, 4px);
      color: var(--color-text-primary);
    }

    .step-subtitle {
      font-size: var(--text-base);
      color: var(--color-text-muted);
      margin: 0;
    }

    /* Footer */
    .wizard-footer {
      padding: var(--space-lg, 24px);
      border-top: 1px solid var(--color-border-subtle);
      display: flex;
      justify-content: space-between;
      gap: var(--space-md, 16px);
    }

    .wizard-btn {
      display: flex;
      align-items: center;
      gap: var(--space-xs, 4px);
      padding: var(--space-sm, 12px) var(--space-lg, 24px);
      border-radius: var(--radius-full, 999px);
      font-size: var(--text-base);
      font-weight: 500;
      cursor: pointer;
      transition: all ${DURATION.NORMAL}ms;
    }

    .wizard-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .wizard-btn--secondary {
      background: transparent;
      border: 1px solid var(--color-border-subtle);
      color: var(--color-text-muted);
    }

    .wizard-btn--secondary:hover:not(:disabled) {
      background: var(--color-bg-secondary);
      color: var(--color-text-primary);
    }

    .wizard-btn--primary {
      background: var(--color-accent-primary);
      border: none;
      color: var(--color-text-on-accent);
    }

    .wizard-btn--primary:hover:not(:disabled) {
      filter: brightness(1.1);
    }

    .spinner {
      width: 16px;
      height: 16px;
      border: 2px solid var(--color-border-strong);
      border-top-color: var(--color-text-on-accent);
      border-radius: 50%;
      animation: spin var(--duration-celebration) var(--ease-linear) infinite;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    /* Responsive */
    @media (max-width: 640px) {
      .wizard-container {
        width: 100vw;
        height: 100vh;
        max-height: 100vh;
        border-radius: 0;
      }

      .type-grid,
      .voice-options,
      .profile-options,
      .review-summary {
        grid-template-columns: 1fr;
      }

      .wizard-progress-step {
        flex: 1;
      }

      .progress-label {
        display: none;
      }
    }
  `;

export function getWizardShellStyles(): string {
  return WIZARD_SHELL_STYLES;
}
