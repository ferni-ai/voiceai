/**
 * Music Dashboard Base, Personality & Coaching Styles
 *
 * Verbatim CSS extracted from the original monolith to preserve
 * byte-for-byte visual parity.
 *
 * @module music-dashboard/styles-base
 */

import { DURATION, EASING } from '../../config/animation-constants.js';

function layoutStyles(): string {
  return `
      .music-dashboard {
        position: fixed;
        inset: 0;
        z-index: var(--z-dropdown);
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 0;
        visibility: hidden;
        transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD},
                    visibility ${DURATION.SLOW}ms ${EASING.STANDARD};
      }

      .music-dashboard--visible {
        opacity: 1;
        visibility: visible;
      }

      .music-dashboard__backdrop {
        position: absolute;
        inset: 0;
        background: var(--backdrop-heavy);
      }

      .music-dashboard__card {
        position: relative;
        width: 90%;
        max-width: clamp(364px, 90vw, 520px);
        max-height: 85vh;
        background: var(--color-background-elevated);
        border-radius: var(--radius-2xl);
        box-shadow: var(--shadow-2xl);
        overflow: hidden;
        display: flex;
        flex-direction: column;
        transform: scale(0.95);
        transition: transform ${DURATION.SLOW}ms ${EASING.SPRING};
      }

      .music-dashboard--visible .music-dashboard__card {
        transform: scale(1);
      }

      .music-dashboard__header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-4) var(--space-5);
        border-bottom: var(--glass-border-subtle);
        background: var(--color-background-secondary);
      }

      .music-dashboard__header-content {
        display: flex;
        align-items: center;
        gap: var(--space-3);
      }

      .music-dashboard__icon {
        width: 28px;
        height: 28px;
        color: var(--color-text-secondary);
      }

      .music-dashboard__title {
        font-family: var(--font-display);
        font-size: var(--text-xl);
        font-weight: var(--font-weight-bold);
        color: var(--color-text-primary);
        margin: 0;
      }

      .music-dashboard__close {
        width: 36px;
        height: 36px;
        border: none;
        background: transparent;
        border-radius: var(--radius-full);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--color-text-secondary);
        transition: background ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .music-dashboard__close:hover {
        background: var(--color-background-glass);
      }

      .music-dashboard__close svg {
        width: 20px;
        height: 20px;
      }

      .music-dashboard__scroll {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-4) var(--space-5) var(--space-6);
      }

      .music-dashboard__section {
        margin-bottom: var(--space-5);
      }

      .music-dashboard__section:last-child {
        margin-bottom: 0;
      }

      .music-dashboard__section-title {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        font-family: var(--font-display);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-secondary);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider);
        margin: 0 0 var(--space-3) 0;
      }

      .music-dashboard__section-icon {
        width: 18px;
        height: 18px;
        color: var(--color-text-secondary);
      }
`;
}

function personalityHeaderStyles(): string {
  return `      /* Personality Section */
      .music-dashboard__personality {
        background: linear-gradient(135deg, 
          var(--persona-tint),
          var(--color-background-secondary)
        );
        border-radius: var(--radius-xl);
        padding: var(--space-4);
      }

      .music-dashboard__personality-header {
        display: flex;
        align-items: flex-start;
        gap: var(--space-3);
        margin-bottom: var(--space-3);
      }

      .music-dashboard__personality-icon {
        width: 32px;
        height: 32px;
        color: var(--color-text-secondary);
        flex-shrink: 0;
      }

      .music-dashboard__personality-label {
        font-family: var(--font-display);
        font-size: var(--text-xl);
        font-weight: var(--font-weight-bold);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-1) 0;
      }

      .music-dashboard__personality-desc {
        font-size: var(--text-base);
        color: var(--color-text-secondary);
        margin: 0;
        line-height: var(--leading-normal);
      }

      .music-dashboard__traits {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        margin-bottom: var(--space-3);
      }

      .music-dashboard__trait {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
      }

      .music-dashboard__trait-name {
        font-weight: var(--font-weight-semibold);
        font-size: var(--text-sm);
        color: var(--color-text-primary);
      }
`;
}

function traitBarStyles(): string {
  return `      .music-dashboard__trait-bar {
        height: 6px;
        background: var(--color-background-elevated);
        border-radius: var(--radius-xs);
        overflow: hidden;
      }

      .music-dashboard__trait-fill {
        height: 100%;
        background: var(--persona-primary);
        border-radius: var(--radius-xs);
        transition: width ${DURATION.SLOW}ms ${EASING.STANDARD};
      }
`;
}

function coachingStyles(): string {
  return `      .music-dashboard__trait-explanation {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }

      .music-dashboard__quote {
        font-style: italic;
        font-size: var(--text-base);
        color: var(--color-text-secondary);
        border-left: 3px solid var(--persona-primary);
        padding-left: var(--space-3);
        margin: 0;
      }

      /* Coaching Message */
      .music-dashboard__coaching {
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg);
        padding: var(--space-3) var(--space-4);
      }

      .music-dashboard__coaching-message {
        font-size: var(--text-base);
        color: var(--color-text-primary);
        line-height: var(--leading-normal);
        margin: 0;
      }
`;
}

export function getMusicBaseStyles(): string {
  return [layoutStyles(), personalityHeaderStyles(), traitBarStyles(), coachingStyles()].join('\n');
}
