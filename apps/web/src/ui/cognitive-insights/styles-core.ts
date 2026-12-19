/**
 * Cognitive Insights Core Modal & Memory List Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module cognitive-insights/styles-core
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { CognitiveCssTokens } from './types.js';

function part1(t: CognitiveCssTokens): string {
  return `
      /* ========================================
         COGNITIVE INSIGHTS - CENTERED FLOATING MODAL
         Matches Menu/Engagement treatment
         ======================================== */

      .cognitive-insights {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--ma-silence, 34px);
        opacity: 0;
        visibility: hidden;
        transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD},
                    visibility ${DURATION.NORMAL}ms ${EASING.STANDARD};
      }

      .cognitive-insights--visible {
        opacity: 1;
        visibility: visible;
      }

      /* Backdrop */
      .cognitive-insights__backdrop {
        position: absolute;
        inset: 0;
        background: ${t.backdrop};
      }

      /* Card */
      .cognitive-insights__card {
        position: relative;
        width: 100%;
        max-width: var(--modal-width, clamp(336px, 90vw, 480px));
        max-height: 80vh;
        background: ${t.cardBg};
        border: 1px solid ${t.cardBorder};
        border-radius: var(--radius-xl, 20px);
        box-shadow: ${t.cardShadow};
        display: flex;
        flex-direction: column;
        overflow: hidden;
        transform: translateY(20px) scale(0.95);
        opacity: 0;
        transition: transform ${DURATION.MODERATE}ms ${EASING.SPRING},
                    opacity ${DURATION.MODERATE}ms ${EASING.STANDARD};
      }

      .cognitive-insights--visible .cognitive-insights__card {
        transform: translateY(0) scale(1);
        opacity: 1;
      }

      /* Header */
      .cognitive-insights__header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-5, 20px) var(--space-6, 24px);
        border-bottom: 1px solid var(--color-border-subtle);
        flex-shrink: 0;
      }

      .cognitive-insights__title {
        font-family: var(--font-display);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
      }

      /* Content */
      .cognitive-insights__content {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-5, 20px);
        display: flex;
        flex-direction: column;
        gap: var(--space-5, 20px);
      }

      /* Conversation count */
      .cognitive-insights__score {
        display: flex;
        align-items: center;
        gap: var(--space-4, 16px);
        padding: var(--space-4, 16px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-xl, 1.25rem);
      }

      .cognitive-insights__score-detail {
        font-size: var(--text-sm);
        color: var(--color-text-muted);
      }

`;
}

function part2(): string {
  return `      /* Memory Sections */
      .cognitive-insights__sections {
        display: flex;
        flex-direction: column;
        gap: var(--space-4, 16px);
      }

      .cognitive-insights__section {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      .cognitive-insights__section-header {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
      }

      .cognitive-insights__section-icon {
        width: 18px;
        height: 18px;
        color: var(--color-accent-text);
      }

      .cognitive-insights__section-icon svg {
        width: 100%;
        height: 100%;
      }

      .cognitive-insights__section h3 {
        flex: 1;
        font-family: var(--font-display);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
      }

      .cognitive-insights__section-count {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        background: var(--color-background-tertiary);
        padding: 2px var(--space-2, 8px);
        border-radius: var(--radius-full);
      }

      /* Memory List */
      .cognitive-insights__memories {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      .cognitive-insights__memory {
        display: flex;
        gap: var(--space-2, 8px);
        padding: var(--space-3, 12px);
        background: var(--color-background-elevated);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-lg, 1rem);
        animation: memorySlideIn ${DURATION.MODERATE}ms ${EASING.SPRING} forwards;
        opacity: 0;
        transform: translateX(-10px);
      }

      @keyframes memorySlideIn {
        to {
          opacity: 1;
          transform: translateX(0);
        }
      }

      .cognitive-insights__memory-content {
        flex: 1;
        min-width: 0;
      }

      .cognitive-insights__memory-content p {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-1, 4px) 0;
        line-height: var(--leading-relaxed);
      }

      .cognitive-insights__memory-meta {
        display: flex;
        gap: var(--space-3, 12px);
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }

      .cognitive-insights__memory-delete {
        width: 28px;
        height: 28px;
        padding: 0;
        background: transparent;
        border: none;
        border-radius: var(--radius-full);
        color: var(--color-text-dimmed);
        cursor: pointer;
        opacity: 0;
        transition: opacity ${DURATION.FAST}ms ${EASING.STANDARD},
                    color ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .cognitive-insights__memory:hover .cognitive-insights__memory-delete {
        opacity: 1;
      }

      .cognitive-insights__memory-delete:hover {
        color: var(--color-semantic-error);
      }

      .cognitive-insights__memory-delete svg {
        width: 16px;
        height: 16px;
      }

`;
}

export function getCognitiveCoreStyles(t: CognitiveCssTokens): string {
  return part1(t) + part2();
}
