/**
 * Digital Twin Profile Shell, Progress, Footer & Intro Styles (Design-Tokenized)
 *
 * @module digital-twin-profile/styles-shell
 */

import { DURATION, EASING } from '../../config/animation-constants.js';

const TWIN_PROFILE_SHELL_STYLES = `
    /* Overlay */
    .twin-profile-overlay {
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

    .twin-profile-overlay.open {
      opacity: 1;
      pointer-events: auto;
    }

    .profile-backdrop {
      position: absolute;
      inset: 0;
      background: var(--color-utility-backdrop);
    }

    /* Container */
    .profile-container {
      position: relative;
      width: 90vw;
      max-width: clamp(448px, 90vw, 640px);
      max-height: 90vh;
      background: var(--color-bg-elevated);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-xl, 20px);
      box-shadow: var(--shadow-xl);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transform: scale(0.95);
      transition: transform ${DURATION.NORMAL}ms ${EASING.SPRING};
    }

    .twin-profile-overlay.open .profile-container {
      transform: scale(1);
    }

    /* Header */
    .profile-header {
      padding: var(--space-md, 16px) var(--space-lg, 24px);
      border-bottom: 1px solid var(--color-border-subtle);
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .profile-title {
      font-family: 'Plus Jakarta Sans', var(--font-display, sans-serif);
      font-size: var(--text-xl);
      font-weight: 600;
      color: var(--color-text-primary);
      margin: 0;
    }

    .profile-subtitle {
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-sm);
      color: var(--color-text-muted);
      margin: 2px 0 0;
    }

    .profile-close {
      background: none;
      border: none;
      color: var(--color-text-muted);
      cursor: pointer;
      padding: var(--space-sm, 8px);
      border-radius: var(--radius-md, 8px);
      transition: all ${DURATION.FAST}ms;
    }

    .profile-close:hover,
    .profile-close:focus-visible {
      background: var(--color-bg-tertiary);
      color: var(--color-text-primary);
    }

    /* Progress */
    .profile-progress {
      padding: var(--space-md, 16px) var(--space-lg, 24px);
    }

    .progress-bar {
      height: 4px;
      background: var(--color-bg-secondary);
      border-radius: 2px;
      overflow: hidden;
      margin-bottom: var(--space-sm, 8px);
    }

    .progress-fill {
      height: 100%;
      background: var(--color-accent-primary);
      border-radius: 2px;
      transition: width ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }

    .progress-steps {
      display: flex;
      justify-content: space-between;
    }

    .progress-step {
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background: var(--color-bg-secondary);
      color: var(--color-text-muted);
      font-size: var(--text-2xs);
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all ${DURATION.FAST}ms;
    }

    .progress-step--complete {
      background: var(--color-accent-primary);
      color: var(--color-text-on-accent);
    }

    .progress-step--current {
      outline: 3px solid var(--color-utility-focus-ring);
    }

    /* Content */
    .profile-content {
      flex: 1;
      overflow-y: auto;
      padding: var(--space-lg, 24px);
    }

    /* Footer */
    .profile-footer {
      padding: var(--space-md, 16px) var(--space-lg, 24px);
      border-top: 1px solid var(--color-border-subtle);
      display: flex;
      justify-content: space-between;
      gap: var(--space-md, 16px);
    }

    .profile-btn {
      padding: var(--space-sm, 10px) var(--space-lg, 24px);
      border-radius: var(--radius-full, 999px);
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-base);
      font-weight: 500;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .profile-btn--primary {
      background: var(--color-accent-primary);
      color: var(--color-text-on-accent);
      border: none;
    }

    .profile-btn--primary:hover,
    .profile-btn--primary:focus-visible {
      filter: brightness(1.1);
    }

    .profile-btn--primary:disabled {
      opacity: 0.7;
      cursor: not-allowed;
    }

    .loading-spinner {
      display: inline-block;
      width: 14px;
      height: 14px;
      border: 2px solid var(--color-border-strong);
      border-top-color: var(--color-text-on-accent);
      border-radius: 50%;
      animation: spin var(--duration-celebration) var(--ease-linear) infinite;
      margin-right: 6px;
      vertical-align: middle;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    .profile-btn--secondary {
      background: none;
      color: var(--color-text-muted);
      border: 1px solid var(--color-border-subtle);
    }

    .profile-btn--secondary:hover,
    .profile-btn--secondary:focus-visible {
      background: var(--color-bg-secondary);
      color: var(--color-text-primary);
    }

    /* Section Styles */
    .section {
      animation: fadeIn ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }

    @keyframes fadeIn {
      from { opacity: 0; transform: translateY(10px); }
      to { opacity: 1; transform: translateY(0); }
    }

    .section-title {
      font-family: 'Plus Jakarta Sans', var(--font-display, sans-serif);
      font-size: var(--text-xl);
      font-weight: 600;
      color: var(--color-text-primary);
      margin: 0 0 var(--space-xs, 4px);
    }

    .section-description {
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-base);
      color: var(--color-text-muted);
      margin: 0 0 var(--space-lg, 24px);
    }

    /* Intro Section */
    .section--intro {
      text-align: center;
    }

    .intro-hero {
      margin-bottom: var(--space-xl, 32px);
    }

    .intro-icon {
      color: var(--color-accent-text);
      margin-bottom: var(--space-md, 16px);
    }

    .intro-title {
      font-family: 'Plus Jakarta Sans', var(--font-display, sans-serif);
      font-size: var(--text-2xl);
      font-weight: 600;
      color: var(--color-text-primary);
      margin: 0 0 var(--space-sm, 8px);
    }

    .intro-description {
      font-family: 'Inter', var(--font-body, sans-serif);
      font-size: var(--text-base);
      color: var(--color-text-secondary);
      max-width: min(380px, 100%);
      margin: 0 auto;
      line-height: 1.6;
    }
  `;

export function getTwinProfileShellStyles(): string {
  return TWIN_PROFILE_SHELL_STYLES;
}
