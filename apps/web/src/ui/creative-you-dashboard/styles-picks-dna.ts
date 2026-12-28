/**
 * Creative You Dashboard Picks & DNA Styles
 *
 * Verbatim CSS extracted from the original monolith with literal color
 * values supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module creative-you-dashboard/styles-picks-dna
 */

import { DURATION } from '../../config/animation-constants.js';
import type { CreativeYouCssTokens } from './types.js';

function part1(tokens: CreativeYouCssTokens): string {
  return `
      .play-overlay {
        position: absolute;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-background-overlay);
        opacity: 0;
        transition: opacity ${DURATION.FAST}ms ease;
      }

      .pick-thumbnail:hover .play-overlay {
        opacity: 1;
      }

      .play-overlay svg {
        width: 40px;
        height: 40px;
        color: var(--color-text-inverse);
      }

      .pick-thumbnail .duration {
        position: absolute;
        bottom: var(--space-2);
        right: var(--space-2);
        background: var(--color-background-overlay);
        color: var(--color-text-inverse);
        font-size: var(--text-2xs);
        padding: var(--space-0_5) var(--space-1-5);
        border-radius: var(--radius-xs);
      }

      .pick-icon-container {
        display: flex;
        align-items: center;
        justify-content: center;
        height: 80px;
        margin: var(--space-3);
        border-radius: var(--radius-md);
      }

      .pick-icon-container svg {
        width: 32px;
        height: 32px;
        color: var(--persona-text);
      }

      .pick-info {
        padding: 0 var(--space-3) var(--space-3);
      }

      .pick-info h4 {
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-1) 0;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }

      .pick-info .channel {
        font-size: var(--text-xs);
        color: var(--color-text-muted);
        margin: 0 0 var(--space-2) 0;
      }

      .pick-info .reason {
        font-size: var(--text-xs);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-2) 0;
        font-style: italic;
      }

      /* Ferni Remembers - Better Than Human memory display */
      .ferni-remembers {
        display: flex;
        align-items: center;
        gap: var(--space-1-5);
        font-size: var(--text-2xs);
        color: var(--persona-text);
        margin: 0 0 var(--space-2) 0;
        padding: var(--space-1-5) var(--space-2);
        background: ${tokens.personaSubtle};
        border-radius: var(--radius-sm);
        font-weight: var(--font-weight-medium);
      }

      .ferni-remembers .memory-icon {
        display: flex;
        opacity: 0.8;
      }

      .ferni-remembers .memory-icon svg {
        width: 12px;
        height: 12px;
      }`;
}

function part2(): string {
  return `
      .pick-meta {
        display: flex;
        align-items: center;
        gap: var(--space-2);
      }

      .pick-meta .duration {
        font-size: var(--text-2xs);
        color: var(--color-text-muted);
      }

      .mood-badge {
        display: inline-block;
        font-size: var(--text-2xs);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-inverse);
        padding: var(--space-0_5) var(--space-2);
        border-radius: var(--radius-full);
      }

      /* Creative DNA */
      .dna-card {
        background: var(--color-background-elevated);
        border-radius: var(--radius-lg);
        padding: var(--space-4);
        border: var(--glass-border-subtle);
      }

      .dna-card[data-loading="true"] {
        min-height: 200px;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .dna-header {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        margin-bottom: var(--space-4);
      }

      .dna-personality .personality-label {
        font-size: var(--text-xl);
        font-weight: var(--font-weight-bold);
        color: var(--color-text-primary);
        display: block;
        margin-bottom: var(--space-1);
      }

      .dna-personality .personality-desc {
        font-size: var(--text-sm);
        color: var(--color-text-secondary);
        margin: 0;
      }

      .share-dna-btn {
        background: var(--color-background-glass);
        border: none;
        padding: var(--space-2-5);
        border-radius: var(--radius-full);
        cursor: pointer;
        color: var(--color-text-muted);
        transition: background ${DURATION.FAST}ms ease;
      }

      .share-dna-btn:hover,
      .share-dna-btn:focus-visible {
        background: var(--persona-primary);
        color: var(--color-text-inverse);
      }

      .dna-stats {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: var(--space-2);
        margin-bottom: var(--space-4);
        padding: var(--space-3);
        background: var(--color-background-secondary);
        border-radius: var(--radius-md);
      }`;
}

export function getDashboardPicksDnaStyles(tokens: CreativeYouCssTokens): string {
  return `${part1(tokens)}
${part2()}`;
}
