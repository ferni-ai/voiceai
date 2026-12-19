/**
 * Voice upload, preview card, subdomain, footer, button, and reduced-motion
 * styles for Agent Page Builder.
 *
 * @module agent-page-builder/styles-steps
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { AgentBuilderCssTokens } from './types.js';

function getVoiceAndPreviewStyles(): string {
  return `
  .voice-upload {
    border: 2px dashed var(--color-border-medium);
    border-radius: var(--radius-xl);
    padding: var(--space-xl);
    text-align: center;
    transition:
      border-color ${DURATION.FAST}ms ${EASING.DECELERATE},
      background ${DURATION.FAST}ms ${EASING.DECELERATE};
    cursor: pointer;
  }

  .voice-upload:hover,
  .voice-upload.dragover {
    border-color: var(--color-accent-primary);
    background: var(--color-accent-primary-alpha-10);
  }

  .voice-upload-icon {
    width: 48px;
    height: 48px;
    margin: 0 auto var(--space-md);
    color: var(--color-text-muted);
  }

  .voice-upload-text {
    font-size: var(--text-base);
    color: var(--color-text-secondary);
    margin-bottom: var(--space-xs);
  }

  .voice-upload-hint {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }

  .voice-file-info {
    display: flex;
    align-items: center;
    gap: var(--space-md);
    padding: var(--space-md);
    background: var(--color-bg-secondary);
    border-radius: var(--radius-lg);
    margin-top: var(--space-md);
  }

  .voice-file-name {
    flex: 1;
    font-size: var(--text-sm);
    color: var(--color-text-primary);
  }

  .voice-file-remove {
    padding: var(--space-xs) var(--space-sm);
    font-size: var(--text-xs);
    color: var(--color-semantic-error);
    background: transparent;
    border: 1px solid var(--color-semantic-error);
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: background ${DURATION.FAST}ms ${EASING.DECELERATE};
  }

  .voice-file-remove:hover {
    background: var(--color-semantic-error-alpha-10);
  }

  .preview-card {
    background: var(--color-bg-secondary);
    border-radius: var(--radius-xl);
    overflow: hidden;
  }

  .preview-header {
    padding: var(--space-lg);
    text-align: center;
  }

  .preview-avatar {
    width: 80px;
    height: 80px;
    border-radius: var(--radius-full);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: var(--text-2xl);
    font-weight: 700;
    color: white;
    margin: 0 auto var(--space-md);
    box-shadow: var(--shadow-lg);
  }

  .preview-name {
    font-size: var(--text-xl);
    font-weight: 600;
    color: var(--color-text-primary);
    margin-bottom: var(--space-2xs);
  }

  .preview-tagline {
    font-size: var(--text-sm);
    color: var(--color-text-secondary);
  }

  .preview-details {
    padding: var(--space-lg);
    border-top: 1px solid var(--color-border-subtle);
  }

  .preview-row {
    display: flex;
    justify-content: space-between;
    padding: var(--space-sm) 0;
  }

  .preview-label {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }

  .preview-value {
    font-size: var(--text-sm);
    color: var(--color-text-primary);
    font-weight: 500;
  }
`;
}

function getFooterAndButtonStyles(tokens: AgentBuilderCssTokens): string {
  return `
  .subdomain-input-wrapper {
    display: flex;
    align-items: center;
    gap: var(--space-xs);
    background: var(--color-bg-primary);
    border: 1px solid var(--color-border-subtle);
    border-radius: var(--radius-lg);
    padding: var(--space-xs) var(--space-md);
  }

  .subdomain-prefix,
  .subdomain-suffix {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
  }

  .subdomain-input {
    flex: 1;
    padding: var(--space-sm) 0;
    font-size: var(--text-base);
    color: var(--color-text-primary);
    background: transparent;
    border: none;
  }

  .subdomain-input:focus {
    outline: none;
  }

  .builder-footer {
    display: flex;
    justify-content: space-between;
    padding: var(--space-lg);
    border-top: 1px solid var(--color-border-subtle);
    background: var(--color-bg-secondary);
  }

  .btn {
    padding: var(--space-sm) var(--space-lg);
    font-size: var(--text-sm);
    font-weight: 500;
    border-radius: var(--radius-lg);
    cursor: pointer;
    transition:
      background ${DURATION.FAST}ms ${EASING.DECELERATE},
      transform ${DURATION.FAST}ms ${EASING.SPRING};
  }

  .btn:active {
    transform: scale(0.98);
  }

  .btn:focus-visible {
    outline: 2px solid var(--color-accent-primary);
    outline-offset: 2px;
  }

  .btn-secondary {
    background: transparent;
    border: 1px solid var(--color-border-medium);
    color: var(--color-text-primary);
  }

  .btn-secondary:hover {
    background: var(--color-bg-tertiary);
  }

  .btn-primary {
    background: var(--color-accent-primary);
    border: none;
    color: var(--color-text-on-accent);
  }

  .btn-primary:hover {
    background: var(--color-accent-hover);
  }

  .btn-primary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .btn-deploy {
    background: var(--color-semantic-success);
  }

  .btn-deploy:hover {
    background: var(--color-semantic-success-hover);
  }

  .deploying {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
  }

  .spinner {
    width: 16px;
    height: 16px;
    border: 2px solid transparent;
    border-top-color: currentColor;
    border-radius: var(--radius-full);
    animation: spin ${tokens.spinDuration} linear infinite;
  }

  @keyframes spin {
    to { transform: rotate(360deg); }
  }

  .skip-link {
    font-size: var(--text-sm);
    color: var(--color-text-muted);
    text-decoration: underline;
    cursor: pointer;
    margin-top: var(--space-md);
    display: inline-block;
  }

  .skip-link:hover {
    color: var(--color-text-secondary);
  }

  @media (prefers-reduced-motion: reduce) {
    .page-builder,
    .page-builder-overlay,
    .progress-dot,
    .color-preset,
    .btn {
      transition: none;
    }
    .spinner {
      animation: none;
    }
  }
`;
}

export function getBuilderStepsStyles(tokens: AgentBuilderCssTokens): string {
  return `${getVoiceAndPreviewStyles()}${getFooterAndButtonStyles(tokens)}`;
}
