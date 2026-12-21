/**
 * Cognitive Insights Patterns & Loading Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module cognitive-insights/styles-patterns
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { CognitiveCssTokens } from './types.js';

function part1(t: CognitiveCssTokens): string {
  return `      .cognitive-insights__patterns {
        padding: var(--space-4, 16px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-xl, 1.25rem);
      }

      .cognitive-insights__patterns-header {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        margin-bottom: var(--space-2, 8px);
      }

      .cognitive-insights__patterns-icon {
        width: 20px;
        height: 20px;
        color: var(--color-accent-text);
      }

      .cognitive-insights__patterns-icon svg {
        width: 100%;
        height: 100%;
      }

      .cognitive-insights__patterns-title {
        font-family: var(--font-display);
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
      }

      .cognitive-insights__patterns-intro {
        font-size: var(--text-sm);
        color: var(--color-text-muted);
        margin: 0 0 var(--space-3, 12px) 0;
        font-style: italic;
      }

      .cognitive-insights__patterns-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      .cognitive-insights__pattern {
        padding: var(--space-3, 12px);
        background: var(--color-background-elevated);
        border-radius: var(--radius-lg, 1rem);
        border-left: 3px solid var(--color-text-muted);
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .cognitive-insights__pattern:hover {
        transform: translateX(4px);
      }

      .cognitive-insights__pattern--high {
        border-left-color: var(--color-accent-text);
        background: linear-gradient(90deg, var(--persona-tint), var(--color-background-elevated));
      }

      .cognitive-insights__pattern--medium {
        border-left-color: ${t.warningColor};
      }

      .cognitive-insights__pattern--low {
        border-left-color: var(--color-text-dimmed);
      }

      .cognitive-insights__pattern-content {
        margin-bottom: var(--space-2, 8px);
      }

      .cognitive-insights__pattern-text {
        font-size: var(--text-sm);
        color: var(--color-text-primary);
        margin: 0;
        line-height: var(--leading-relaxed);
      }

      .cognitive-insights__pattern-examples {
        display: flex;
        flex-direction: column;
        gap: var(--space-1, 4px);
        margin-top: var(--space-2, 8px);
        padding-left: var(--space-3, 12px);
        border-left: 1px solid var(--color-border-subtle);
      }

      .cognitive-insights__pattern-example {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        font-style: italic;
      }

      .cognitive-insights__pattern-meta {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }

      .cognitive-insights__pattern-confidence {
        font-size: var(--text-xs);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-accent-text);
      }

      .cognitive-insights__pattern--medium .cognitive-insights__pattern-confidence {
        color: ${t.warningColor};
      }

      .cognitive-insights__pattern--low .cognitive-insights__pattern-confidence {
        color: var(--color-text-muted);
      }

      .cognitive-insights__pattern-freq {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
      }

`;
}

function part2(): string {
  return `      /* Pattern Category Grouping */
      .cognitive-insights__patterns-grouped {
        display: flex;
        flex-direction: column;
        gap: var(--space-5, 20px);
      }

      .cognitive-insights__pattern-category {
        background: var(--color-background-elevated);
        border-radius: var(--radius-xl, 1.25rem);
        padding: var(--space-4, 16px);
        border: 1px solid var(--color-border-subtle);
      }

      .cognitive-insights__pattern-category-header {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        margin-bottom: var(--space-3, 12px);
        padding-bottom: var(--space-2, 8px);
        border-bottom: 1px solid var(--color-border-subtle);
      }

      .cognitive-insights__pattern-category-icon {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 24px;
        height: 24px;
        color: var(--color-accent-text);
      }

      .cognitive-insights__pattern-category-icon svg {
        width: 18px;
        height: 18px;
      }

      .cognitive-insights__pattern-category-title {
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
        letter-spacing: 0.02em;
      }

      /* Empty Patterns State */
      .cognitive-insights__patterns--empty {
        text-align: center;
      }

      .cognitive-insights__patterns-empty {
        padding: var(--space-4, 16px) 0;
      }

      .cognitive-insights__patterns-empty p {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-2, 8px) 0;
      }

      .cognitive-insights__patterns-hint {
        font-size: var(--text-xs);
        color: var(--color-accent-text);
        font-style: italic;
      }

      /* Loading State */
      .cognitive-insights__loading {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-8, 32px);
        color: var(--color-text-muted);
        font-size: var(--text-sm);
      }

`;
}

export function getCognitivePatternsStyles(t: CognitiveCssTokens): string {
  return part1(t) + part2();
}
