/**
 * Cognitive Insights Superhuman Section Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module cognitive-insights/styles-superhuman
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { CognitiveCssTokens } from './types.js';

function part1(t: CognitiveCssTokens): string {
  return `      /* Patterns */
      /* ========================================
       * SUPERHUMAN INSIGHTS SECTION
       * "Better than human" proactive memory
       * ======================================== */
      
      .cognitive-insights__superhuman {
        padding: var(--space-4, 16px);
        background: linear-gradient(135deg, ${t.superhumanTint}, var(--color-background-secondary));
        border-radius: var(--radius-xl, 1.25rem);
        border: 1px solid ${t.personaPrimary};
        margin-bottom: var(--space-4, 16px);
      }

      .cognitive-insights__superhuman-header {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        margin-bottom: var(--space-2, 8px);
      }

      .cognitive-insights__superhuman-icon {
        width: 20px;
        height: 20px;
        color: var(--color-accent-text);
      }

      .cognitive-insights__superhuman-icon svg {
        width: 100%;
        height: 100%;
      }

      .cognitive-insights__superhuman-title {
        font-size: var(--text-base);
        font-weight: 600;
        color: var(--color-text-primary);
        margin: 0;
        flex: 1;
      }

      .cognitive-insights__superhuman-badge {
        font-size: var(--text-xs);
        font-weight: 500;
        padding: var(--space-1, 4px) var(--space-2, 8px);
        background: ${t.personaPrimary};
        color: white;
        border-radius: var(--radius-full, 9999px);
      }

      .cognitive-insights__superhuman-intro {
        font-size: var(--text-sm);
        color: var(--color-text-muted);
        margin: 0 0 var(--space-3, 12px) 0;
        font-style: italic;
      }

      .cognitive-insights__superhuman-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

`;
}

function part2(t: CognitiveCssTokens): string {
  return `      .cognitive-insights__superhuman-insight {
        display: flex;
        gap: var(--space-3, 12px);
        padding: var(--space-3, 12px);
        background: var(--color-background-elevated);
        border-radius: var(--radius-lg, 1rem);
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .cognitive-insights__superhuman-insight:hover {
        transform: translateX(4px);
      }

      .cognitive-insights__superhuman-insight--high {
        border-left: 3px solid ${t.personaPrimary};
        background: linear-gradient(90deg, var(--persona-tint), var(--color-background-elevated));
      }

      .cognitive-insights__superhuman-insight--medium {
        border-left: 3px solid var(--color-text-muted);
      }

      .cognitive-insights__superhuman-insight-icon {
        width: 24px;
        height: 24px;
        color: var(--color-accent-text);
        flex-shrink: 0;
      }

      .cognitive-insights__superhuman-insight-icon svg {
        width: 100%;
        height: 100%;
      }

      .cognitive-insights__superhuman-insight-content {
        flex: 1;
        min-width: 0;
      }

      .cognitive-insights__superhuman-insight-header {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        margin-bottom: var(--space-1, 4px);
      }

      .cognitive-insights__superhuman-insight-type {
        font-size: var(--text-xs);
        font-weight: 500;
        color: var(--color-text-muted);
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .cognitive-insights__superhuman-insight-tone {
        display: inline-flex;
        width: 16px;
        height: 16px;
        color: var(--color-accent-text);
      }

      .cognitive-insights__superhuman-insight-tone svg {
        width: 100%;
        height: 100%;
      }

      .cognitive-insights__superhuman-insight-phrase {
        font-size: var(--text-sm);
        color: var(--color-text-primary);
        margin: 0;
        line-height: 1.5;
      }

      /* Dark theme for superhuman section */
      [data-theme="midnight"] .cognitive-insights__superhuman {
        background: linear-gradient(135deg, ${t.midnightSuperhumanTint}, var(--color-background-tertiary));
      }

      [data-theme="midnight"] .cognitive-insights__superhuman-insight {
        background: var(--color-background-secondary);
      }

      [data-theme="midnight"] .cognitive-insights__superhuman-insight--high {
        background: linear-gradient(90deg, var(--persona-tint), var(--color-background-secondary));
      }

`;
}

export function getCognitiveSuperhumanStyles(t: CognitiveCssTokens): string {
  return part1(t) + part2(t);
}
