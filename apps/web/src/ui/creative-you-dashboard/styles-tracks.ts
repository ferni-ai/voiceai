/**
 * Creative You Dashboard Tracks, Empty States & Reduced Motion Styles
 *
 * Verbatim CSS extracted from the original monolith to preserve byte-for-byte
 * visual parity.
 *
 * @module creative-you-dashboard/styles-tracks
 */

import { DURATION, EASING } from '../../config/animation-constants.js';

function part1(): string {
  return `
      .dna-stats .stat {
        text-align: center;
      }

      .dna-stats .stat-value {
        display: block;
        font-size: var(--text-xl);
        font-weight: var(--font-weight-bold);
        color: var(--persona-text);
      }

      .dna-stats .stat-label {
        font-size: var(--text-2xs);
        color: var(--color-text-muted);
      }

      .dna-interests h5 {
        font-size: var(--text-xs);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-2) 0;
      }

      .interest-bars {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }

      .interest-bar {
        display: flex;
        align-items: center;
        gap: var(--space-2);
      }

      .interest-bar .interest-name {
        width: min(100px, 100%);
        font-size: var(--text-xs);
        color: var(--color-text-secondary);
        text-transform: capitalize;
      }

      .interest-bar .bar-container {
        flex: 1;
        height: 8px;
        background: var(--color-background-secondary);
        border-radius: var(--radius-full);
        overflow: hidden;
      }

      .interest-bar .bar-fill {
        height: 100%;
        background: var(--persona-primary);
        border-radius: var(--radius-full);
        transition: width ${DURATION.SLOW}ms ${EASING.SPRING};
      }

      /* Learning Tracks */
      .tracks-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }

      .tracks-list[data-loading="true"] {
        min-height: 100px;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .track-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-3) var(--space-4);
        background: var(--color-background-elevated);
        border: var(--glass-border-subtle);
        border-radius: var(--radius-lg);
        transition: border-color ${DURATION.FAST}ms ease;
      }

      .track-card:hover {
        border-color: var(--persona-text);
      }

      .track-info h4 {
        font-size: var(--text-sm);
        font-weight: var(--font-weight-semibold);
        color: var(--color-text-primary);
        margin: 0 0 var(--space-1) 0;
      }

      .track-info p {
        font-size: var(--text-xs);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-1) 0;
      }`;
}

function part2(): string {
  return `
      .track-meta {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        font-size: var(--text-2xs);
        color: var(--color-text-muted);
      }

      .start-track-btn {
        background: var(--persona-primary);
        color: var(--color-text-inverse);
        border: none;
        padding: var(--space-2) var(--space-4);
        border-radius: var(--radius-full);
        font-size: var(--text-xs);
        font-weight: var(--font-weight-semibold);
        cursor: pointer;
        transition: transform ${DURATION.FAST}ms ease,
                    box-shadow ${DURATION.FAST}ms ease;
      }

      .start-track-btn:hover,
      .start-track-btn:focus-visible {
        transform: scale(1.05);
        box-shadow: var(--shadow-glow);
      }

      .empty-state {
        text-align: center;
        color: var(--color-text-muted);
        padding: var(--space-4);
      }

      .empty-pick,
      .empty-dna {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        padding: var(--space-6);
        text-align: center;
        min-height: 120px;
      }

      .empty-pick .empty-icon,
      .empty-dna .empty-icon {
        width: 48px;
        height: 48px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-background-glass);
        border-radius: var(--radius-full);
        color: var(--color-text-muted);
        margin-bottom: var(--space-3);
      }

      .empty-pick .empty-icon svg,
      .empty-dna .empty-icon svg {
        width: 24px;
        height: 24px;
      }

      .empty-pick p,
      .empty-dna p {
        font-size: var(--text-sm);
        color: var(--color-text-muted);
        margin: 0;
        line-height: var(--leading-normal);
        max-width: min(200px, 100%);
      }

      /* Reduced motion */
      @media (prefers-reduced-motion: reduce) {
        .creative-dashboard-content,
        .pick-card,
        .start-track-btn,
        .share-dna-btn,
        .interest-bar .bar-fill {
          transition: none;
        }
      }
    `;
}

export function getDashboardTracksStyles(): string {
  return `${part1()}
${part2()}`;
}
