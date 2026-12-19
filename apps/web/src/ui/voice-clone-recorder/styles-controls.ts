/**
 * Voice Clone Recorder Controls & Navigation Styles
 *
 * @module voice-clone-recorder/styles-controls
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { VcrCssTokens } from './types.js';

export function getVcrControlStyles(t: VcrCssTokens): string {
  return `  /* Controls */
  .vcr-controls {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-4, 16px);
    margin-bottom: var(--space-5, 20px);
  }

  .vcr-record-btn {
    width: 72px;
    height: 72px;
    border-radius: var(--radius-full, 999px);
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all ${DURATION.FAST}ms ${EASING.SPRING};
  }

  .vcr-record-btn.idle {
    background: linear-gradient(135deg, ${t.c4}, ${t.c7});
    box-shadow: ${t.s2};
  }

  .vcr-record-btn.idle:hover {
    transform: scale(1.05);
    box-shadow: ${t.s3};
  }

  .vcr-record-btn.recording {
    background: linear-gradient(135deg, ${t.c8}, ${t.c9});
    box-shadow: ${t.s4};
    animation: vcr-pulse ${t.d1} ease-in-out infinite;
  }

  @keyframes vcr-pulse {
    0%, 100% { box-shadow: ${t.s4}; }
    50% { box-shadow: ${t.s5}; }
  }

  @keyframes vcr-spin {
    to { transform: rotate(360deg); }
  }

  .vcr-spinner {
    animation: vcr-spin ${t.d2} linear infinite;
  }

  .vcr-record-btn svg {
    color: white;
  }

  .vcr-controls-hint {
    font-size: ${t.fs08};
    color: var(--color-text-muted);
  }

  /* Navigation */
  .vcr-nav {
    display: flex;
    justify-content: space-between;
    gap: var(--space-3, 12px);
  }

  .vcr-nav-btn {
    flex: 1;
    padding: var(--space-3, 12px) var(--space-4, 16px);
    border-radius: var(--radius-lg, 12px);
    font-size: ${t.fs09};
    font-weight: 500;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2, 8px);
    transition: all ${DURATION.FAST}ms ease;
  }

  .vcr-nav-btn--secondary {
    background: var(--color-bg-secondary);
    color: var(--color-text-secondary);
    border: 1px solid var(--color-border-subtle);
  }

  .vcr-nav-btn--secondary:hover {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .vcr-nav-btn--primary {
    background: ${t.c4};
    color: var(--color-text-on-accent);
    border: none;
  }

  .vcr-nav-btn--primary:hover:not(:disabled) {
    filter: brightness(1.1);
  }

  .vcr-nav-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }`;
}
