/**
 * Insights View Layout & Presence Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module insights-view/styles-layout
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { INSIGHTS_EXTRA_STYLES } from '../insights-view-render.js';
import type { InsightsCssTokens } from './types.js';

function part1(t: InsightsCssTokens): string {
  return `
      /* ========================================
         INSIGHTS VIEW - "What I'm Noticing"
         A relationship moment, not a dashboard
         ======================================== */

      .insights-view {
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

      .insights-view--visible {
        opacity: 1;
        visibility: visible;
      }

      /* Backdrop - Warm, contemplative */
      .insights-view__backdrop {
        position: absolute;
        inset: 0;
        background: ${t.backdrop};
      }

      /* Card - Floating, centered */
      .insights-view__card {
        position: relative;
        width: 100%;
        max-width: clamp(320px, 90vw, 440px);
        max-height: 85vh;
        background: ${t.cardBg};
        border-radius: var(--radius-2xl, 1.5rem);
        box-shadow: var(--shadow-2xl);
        border: 1px solid var(--color-border-subtle);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        transform: translateY(20px) scale(0.96);
        opacity: 0;
        transition: transform ${DURATION.MODERATE}ms ${EASING.SPRING},
                    opacity ${DURATION.MODERATE}ms ${EASING.STANDARD};
      }

      .insights-view--visible .insights-view__card {
        transform: translateY(0) scale(1);
        opacity: 1;
      }

      /* Header - Warm, personal */
      .insights-view__header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        padding: var(--space-5, 20px) var(--space-6, 24px);
        border-bottom: 1px solid var(--color-border-subtle);
        flex-shrink: 0;
      }

      .insights-view__header-content {
        display: flex;
        flex-direction: column;
        gap: var(--space-1, 4px);
      }

      .insights-view__eyebrow {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-accent-text);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider, 0.1em);
      }

      .insights-view__title {
        font-family: var(--font-display);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
        line-height: 1.2;
      }

      /* Content */
      .insights-view__content {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-4, 16px) var(--space-5, 20px);
        display: flex;
        flex-direction: column;
        gap: var(--space-4, 16px);
      }

      ${INSIGHTS_EXTRA_STYLES}

      /* Section Base */
      .insights-section {
        opacity: 0;
        transform: translateY(10px);
        animation: insightsSectionEnter ${DURATION.MODERATE}ms ${EASING.SPRING} forwards;
      }

      @keyframes insightsSectionEnter {
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }

      .insights-section__title {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-muted);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider, 0.05em);
        margin: 0 0 var(--space-3, 12px) 0;
      }

      .insights-section__icon {
        width: 14px;
        height: 14px;
        color: var(--color-text-dimmed);
      }

      .insights-section__icon svg {
        width: 100%;
        height: 100%;
      }
`;
}

function part2(): string {
  return `
      /* ========================================
         PRESENCE SECTION
         ======================================== */

      .insights-section--presence {
        background: var(--color-background-secondary);
        border-radius: var(--radius-xl, 1.25rem);
        padding: var(--space-4, 16px);
        border: 1px solid var(--color-border-subtle);
      }

      .insights-presence {
        display: flex;
        align-items: center;
        gap: var(--space-4, 16px);
      }

      .insights-presence__icon {
        width: 52px;
        height: 52px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-background-tertiary);
        border-radius: var(--radius-xl, 1.25rem);
        color: var(--color-text-secondary);
        transition: all ${DURATION.SLOW}ms ${EASING.GENTLE};
      }

      .insights-presence__icon svg {
        width: 28px;
        height: 28px;
      }

      .insights-presence__icon.energy-high {
        color: var(--color-semantic-success);
        background: var(--color-semantic-success-glow);
      }

      .insights-presence__icon.energy-medium {
        color: var(--color-accent-text);
        background: var(--persona-tint, var(--color-accent-subtle));
      }

      .insights-presence__icon.energy-low {
        color: var(--color-text-dimmed);
        background: var(--color-background-tertiary);
      }

      .insights-presence__content {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .insights-presence__label {
        font-family: var(--font-body);
        font-size: var(--text-base);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary);
      }

      .insights-presence__energy {
        font-size: var(--text-sm);
        color: var(--color-text-muted);
      }

      .insights-presence__message {
        margin: var(--space-3, 12px) 0 0 0;
        font-size: var(--text-sm);
        font-style: italic;
        color: var(--color-text-secondary);
        line-height: var(--leading-relaxed);
      }

      .insights-presence__note {
        margin: var(--space-3, 12px) 0 0 0;
        padding-top: var(--space-3, 12px);
        border-top: 1px solid var(--color-border-subtle);
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
      }
`;
}

export function getInsightsLayoutStyles(t: InsightsCssTokens): string {
  return part1(t) + part2();
}
