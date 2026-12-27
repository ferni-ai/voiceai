/**
 * Track Detail Modal Styles
 *
 * Verbatim CSS for #track-detail-styles extracted from the original monolith
 * with literal color values supplied by the facade.
 *
 * @module creative-you-dashboard/styles-track
 */

import type { CreativeYouCssTokens } from './types.js';

function part1(tokens: CreativeYouCssTokens): string {
  return `
        .track-detail-modal {
          position: fixed;
          inset: 0;
          z-index: var(--z-modal);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: var(--space-4, 16px);
        }
        .track-detail-backdrop {
          position: absolute;
          inset: 0;
          background: ${tokens.backdrop};
        }
        .track-detail-content {
          position: relative;
          background: var(--color-background-elevated);
          border-radius: var(--radius-2xl);
          max-width: clamp(336px, 90vw, 480px);
          width: 100%;
          max-height: 80vh;
          overflow: hidden;
          display: flex;
          flex-direction: column;
          box-shadow: var(--shadow-2xl);
        }
        .track-detail-content header {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          padding: var(--space-5) var(--space-5) var(--space-3);
          border-bottom: var(--glass-border-subtle);
        }
        .track-detail-content .eyebrow {
          font-size: var(--text-2xs);
          text-transform: uppercase;
          letter-spacing: var(--tracking-wider);
          color: var(--persona-text);
          margin-bottom: var(--space-1);
          display: block;
        }
        .track-detail-content h2 {
          font-size: var(--text-xl);
          font-weight: var(--font-weight-bold);
          color: var(--color-text-primary);
          margin: 0 0 var(--space-2);
        }
        .track-detail-content .track-desc {
          font-size: var(--text-sm);
          color: var(--color-text-secondary);
          margin: 0;
          line-height: var(--leading-normal);
        }
        .close-track-btn {
          background: none;
          border: none;
          padding: var(--space-2);
          cursor: pointer;
          color: var(--color-text-muted);
          border-radius: var(--radius-full);
          transition: background var(--duration-fast) ease;
        }
        .close-track-btn:hover {
          background: var(--color-background-glass);
        }
        .track-episodes {
          flex: 1;
          overflow-y: auto;
          padding: var(--space-3) var(--space-5);
        }`;
}

function part2(): string {
  return `        .track-episode {
          display: flex;
          align-items: center;
          gap: var(--space-3);
          padding: var(--space-3) 0;
          border-bottom: var(--glass-border-subtle);
        }
        .track-episode:last-child {
          border-bottom: none;
        }
        .episode-number {
          width: 28px;
          height: 28px;
          border-radius: var(--radius-full);
          background: var(--color-background-glass);
          color: var(--color-text-muted);
          font-size: var(--text-xs);
          font-weight: var(--font-weight-semibold);
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }
        .episode-info {
          flex: 1;
        }
        .episode-info h4 {
          font-size: var(--text-sm);
          font-weight: var(--font-weight-semibold);
          color: var(--color-text-primary);
          margin: 0 0 var(--space-0_5);
        }
        .episode-info p {
          font-size: var(--text-xs);
          color: var(--color-text-muted);
          margin: 0;
        }
        .play-episode-btn {
          width: 36px;
          height: 36px;
          border-radius: var(--radius-full);
          background: var(--persona-primary);
          color: var(--color-text-inverse);
          border: none;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          transition: transform var(--duration-fast) ease, box-shadow var(--duration-fast) ease;
        }
        .play-episode-btn:hover {
          transform: scale(1.1);
          box-shadow: var(--shadow-glow);
        }
        .track-cta {
          padding: var(--space-4) var(--space-5);
          border-top: var(--glass-border-subtle);
        }
        .start-first-btn {
          width: 100%;
          padding: var(--space-3-5);
          background: var(--persona-primary);
          color: var(--color-text-inverse);
          border: none;
          border-radius: var(--radius-lg);
          font-size: var(--text-base);
          font-weight: var(--font-weight-semibold);
          cursor: pointer;
          transition: transform var(--duration-fast) ease, box-shadow var(--duration-fast) ease;
        }
        .start-first-btn:hover {
          transform: translateY(-1px);
          box-shadow: var(--shadow-glow);
        }
      `;
}

export function getTrackDetailStyles(tokens: CreativeYouCssTokens): string {
  return `${part1(tokens)}
${part2()}`;
}
