/**
 * Voice Clone Recorder Shell, Progress, Prompt & Visualizer Styles
 *
 * @module voice-clone-recorder/styles-shell
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { VcrCssTokens } from './types.js';

function partShellAndHeader(t: VcrCssTokens): string {
  return `
  .voice-clone-recorder-overlay {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-4, 16px);
  }

  .voice-clone-recorder-backdrop {
    position: absolute;
    inset: 0;
    background: ${t.c1};
  }

  .voice-clone-recorder-modal {
    position: relative;
    width: 100%;
    max-width: clamp(392px, 90vw, 560px);
    max-height: 90vh;
    background: ${t.c2};
    border-radius: var(--radius-2xl, 24px);
    box-shadow: var(--shadow-2xl);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    transform: scale(0.95);
    opacity: 0;
    transition: transform ${DURATION.SLOW}ms ${EASING.SPRING}, 
                opacity ${DURATION.SLOW}ms ${EASING.GENTLE};
  }

  .voice-clone-recorder-modal.visible {
    transform: scale(1);
    opacity: 1;
  }

  .vcr-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-4, 16px) var(--space-5, 20px);
    border-bottom: 1px solid ${t.c3};
  }

  .vcr-header-content {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .vcr-eyebrow {
    font-size: ${t.fs07};
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--color-text-muted);
    font-weight: 600;
  }

  .vcr-title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs12};
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 0;
  }

  .vcr-close-btn {
    width: 36px;
    height: 36px;
    border-radius: var(--radius-full, 999px);
    background: transparent;
    border: none;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-text-muted);
    transition: all ${DURATION.FAST}ms ease;
  }

  .vcr-close-btn:hover,
  .vcr-close-btn:focus-visible {
    background: var(--color-bg-tertiary);
    color: var(--color-text-primary);
  }

  .vcr-content {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-5, 20px);
  }`;
}

function partProgressPromptVisualizer(t: VcrCssTokens): string {
  return `  /* Progress Section */
  .vcr-progress {
    margin-bottom: var(--space-5, 20px);
  }

  .vcr-progress-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: var(--space-2, 8px);
  }

  .vcr-progress-label {
    font-size: ${t.fs085};
    color: var(--color-text-muted);
  }

  .vcr-progress-count {
    font-size: ${t.fs085};
    font-weight: 600;
    color: ${t.c4};
  }

  .vcr-progress-bar {
    height: 8px;
    background: var(--color-bg-secondary);
    border-radius: 4px;
    overflow: hidden;
  }

  .vcr-progress-fill {
    height: 100%;
    background: linear-gradient(90deg, var(--color-accent), ${t.c5});
    border-radius: 4px;
    transition: width ${DURATION.NORMAL}ms ${EASING.STANDARD};
  }

  .vcr-progress-complete {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    padding: var(--space-3, 12px);
    background: color-mix(in srgb, ${t.c4} 15%, transparent);
    border: 1px solid color-mix(in srgb, ${t.c4} 30%, transparent);
    border-radius: var(--radius-lg, 12px);
    margin-top: var(--space-3, 12px);
  }

  .vcr-progress-complete svg {
    color: ${t.c4};
  }

  .vcr-progress-complete span {
    font-size: ${t.fs085};
    color: ${t.c4};
  }

  /* Prompt Card */
  .vcr-prompt-card {
    background: var(--color-bg-secondary);
    border-radius: var(--radius-xl, 16px);
    padding: var(--space-5, 20px);
    margin-bottom: var(--space-4, 16px);
  }

  .vcr-prompt-category {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1, 4px);
    font-size: ${t.fs07};
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--color-text-muted);
    padding: var(--space-1, 4px) var(--space-2, 8px);
    background: var(--color-bg-tertiary);
    border-radius: var(--radius-full, 999px);
    margin-bottom: var(--space-3, 12px);
  }

  .vcr-prompt-text {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs11};
    line-height: 1.6;
    color: var(--color-text-primary);
    margin: 0 0 var(--space-3, 12px);
  }

  .vcr-prompt-tip {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    font-size: ${t.fs08};
    color: var(--color-text-muted);
    font-style: italic;
  }

  .vcr-prompt-tip svg {
    flex-shrink: 0;
    color: var(--color-accent);
  }

  /* Recording Visualizer */
  .vcr-visualizer-container {
    position: relative;
    height: 80px;
    background: var(--color-bg-secondary);
    border-radius: var(--radius-lg, 12px);
    margin-bottom: var(--space-4, 16px);
    overflow: hidden;
  }

  .vcr-visualizer {
    width: 100%;
    height: 100%;
  }

  .vcr-recording-time {
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    font-family: var(--font-mono, monospace);
    font-size: ${t.fs15};
    font-weight: 600;
    color: var(--color-text-primary);
    text-shadow: ${t.s1};
  }

  .vcr-recording-time.recording {
    color: ${t.c6};
  }`;
}

export function getVcrShellStyles(t: VcrCssTokens): string {
  return `${partShellAndHeader(t)}\n\n${partProgressPromptVisualizer(t)}`;
}
