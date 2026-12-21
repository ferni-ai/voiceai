/**
 * Voice Clone Recorder Samples, Footer & Responsive Styles
 *
 * @module voice-clone-recorder/styles-samples
 */

import { DURATION } from '../../config/animation-constants.js';
import type { VcrCssTokens } from './types.js';

function partSamplesList(t: VcrCssTokens): string {
  return `  /* Samples List */
  .vcr-samples {
    margin-top: var(--space-5, 20px);
    border-top: 1px solid var(--color-border-subtle);
    padding-top: var(--space-4, 16px);
  }

  .vcr-samples-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: var(--space-3, 12px);
  }

  .vcr-samples-title {
    font-size: ${t.fs09};
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .vcr-sample-item {
    display: flex;
    align-items: center;
    gap: var(--space-3, 12px);
    padding: var(--space-3, 12px);
    background: var(--color-bg-secondary);
    border-radius: var(--radius-lg, 12px);
    margin-bottom: var(--space-2, 8px);
  }

  .vcr-sample-play {
    width: 36px;
    height: 36px;
    border-radius: var(--radius-full, 999px);
    background: ${t.c4};
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-text-on-accent);
    flex-shrink: 0;
    transition: all ${DURATION.FAST}ms ease;
  }

  .vcr-sample-play:hover {
    transform: scale(1.05);
  }

  .vcr-sample-info {
    flex: 1;
    min-width: 0;
  }

  .vcr-sample-prompt {
    font-size: ${t.fs08};
    color: var(--color-text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .vcr-sample-meta {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    font-size: ${t.fs075};
    color: var(--color-text-muted);
  }

  .vcr-sample-quality {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .vcr-sample-quality.excellent { color: ${t.c10}; }
  .vcr-sample-quality.good { color: ${t.c11}; }
  .vcr-sample-quality.poor { color: ${t.c6}; }

  .vcr-sample-delete {
    width: 32px;
    height: 32px;
    border-radius: var(--radius-md, 8px);
    background: transparent;
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-text-muted);
    transition: all ${DURATION.FAST}ms ease;
  }

  .vcr-sample-delete:hover {
    background: color-mix(in srgb, ${t.c6} 10%, transparent);
    color: ${t.c6};
  }`;
}

function partFooterAndResponsive(t: VcrCssTokens): string {
  return `  /* Footer */
  .vcr-footer {
    padding: var(--space-4, 16px) var(--space-5, 20px);
    border-top: 1px solid var(--color-border-subtle);
    display: flex;
    gap: var(--space-3, 12px);
  }

  .vcr-footer-btn {
    flex: 1;
    padding: var(--space-3, 12px);
    border-radius: var(--radius-lg, 12px);
    font-size: ${t.fs09};
    font-weight: 500;
    cursor: pointer;
    transition: all ${DURATION.FAST}ms ease;
  }

  .vcr-footer-btn--secondary {
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
    border: 1px solid var(--color-border-subtle);
  }

  .vcr-footer-btn--secondary:hover {
    background: var(--color-bg-tertiary);
  }

  .vcr-footer-btn--primary {
    background: ${t.c4};
    color: var(--color-text-on-accent);
    border: none;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2, 8px);
  }

  .vcr-footer-btn--primary:hover:not(:disabled) {
    filter: brightness(1.1);
  }

  .vcr-footer-btn--primary:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  /* Responsive */
  @media (max-width: 480px) {
    .voice-clone-recorder-modal {
      max-height: 100vh;
      border-radius: 0;
    }

    .vcr-prompt-text {
      font-size: ${t.fs10};
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .vcr-record-btn.recording {
      animation: none;
    }
  }
`;
}

export function getVcrSampleStyles(t: VcrCssTokens): string {
  return `${partSamplesList(t)}\n\n${partFooterAndResponsive(t)}`;
}
