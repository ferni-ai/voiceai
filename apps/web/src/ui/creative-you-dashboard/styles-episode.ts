/**
 * Episode Detail Modal Styles
 *
 * Verbatim CSS for #episode-detail-styles extracted from the original monolith
 * with literal color values supplied by the facade.
 *
 * @module creative-you-dashboard/styles-episode
 */

import type { CreativeYouCssTokens } from './types.js';

function part1(tokens: CreativeYouCssTokens): string {
  return `
          .episode-detail-modal {
            position: fixed;
            inset: 0;
            z-index: var(--z-modal);
            display: flex;
            align-items: center;
            justify-content: center;
            padding: var(--space-4, 16px);
          }
          .episode-detail-backdrop {
            position: absolute;
            inset: 0;
            background: ${tokens.backdrop};
          }
          .episode-detail-content {
            position: relative;
            background: var(--color-background-elevated);
            border-radius: var(--radius-2xl);
            max-width: clamp(294px, 90vw, 420px);
            width: 100%;
            max-height: 85vh;
            overflow-y: auto;
            box-shadow: var(--shadow-2xl);
          }
          .episode-detail-content header {
            position: sticky;
            top: 0;
            display: flex;
            justify-content: flex-end;
            padding: var(--space-3);
            background: var(--color-background-elevated);
          }
          .close-episode-btn {
            background: var(--color-background-glass);
            border: none;
            padding: var(--space-2);
            cursor: pointer;
            color: var(--color-text-muted);
            border-radius: var(--radius-full);
            transition: background var(--duration-fast) ease;
          }
          .close-episode-btn:hover {
            background: var(--color-accent-subtle);
          }
          .episode-hero {
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: var(--space-3);
            padding: 0 var(--space-5) var(--space-4);
          }
          .podcast-icon {
            width: 64px;
            height: 64px;
            background: var(--persona-primary);
            color: var(--color-text-inverse);
            border-radius: var(--radius-xl);
            display: flex;
            align-items: center;
            justify-content: center;
          }
          .podcast-icon svg {
            width: 32px;
            height: 32px;
          }
          .podcast-name {
            font-size: var(--text-sm);
            color: var(--color-text-muted);
          }`;
}

function part2(): string {
  return `          .episode-body {
            padding: 0 var(--space-5) var(--space-4);
          }
          .episode-body h2 {
            font-size: var(--text-xl);
            font-weight: var(--font-weight-bold);
            color: var(--color-text-primary);
            margin: 0 0 var(--space-2);
            text-align: center;
          }
          .episode-duration {
            font-size: var(--text-sm);
            color: var(--persona-text);
            text-align: center;
            margin: 0 0 var(--space-4);
          }
          .episode-summary {
            font-size: var(--text-sm);
            line-height: var(--leading-normal);
            color: var(--color-text-secondary);
            margin: 0;
          }
          .discussion-prompts {
            margin-top: var(--space-5);
            padding: var(--space-4);
            background: var(--color-background-secondary);
            border-radius: var(--radius-lg);
          }
          .discussion-prompts h4 {
            font-size: var(--text-sm);
            font-weight: var(--font-weight-semibold);
            color: var(--color-text-primary);
            margin: 0 0 var(--space-3);
          }
          .discussion-prompts ul {
            margin: 0;
            padding-left: var(--space-5);
          }
          .discussion-prompts li {
            font-size: var(--text-sm);
            color: var(--color-text-secondary);
            margin-bottom: var(--space-2);
            line-height: var(--leading-normal);
          }
          .discussion-prompts li:last-child {
            margin-bottom: 0;
          }
          .episode-cta {
            padding: var(--space-4) var(--space-5) var(--space-5);
            border-top: var(--glass-border-subtle);
          }
          .listen-hint {
            font-size: var(--text-xs);
            color: var(--color-text-muted);
            margin: 0 0 var(--space-3);
            text-align: center;
          }
          .podcast-links {
            display: flex;
            gap: var(--space-2);
            justify-content: center;
          }
          .podcast-link {
            padding: var(--space-2-5) var(--space-4);
            background: var(--color-background-glass);
            color: var(--color-text-primary);
            text-decoration: none;
            font-size: var(--text-sm);
            font-weight: var(--font-weight-medium);
            border-radius: var(--radius-full);
            transition: background var(--duration-fast) ease;
          }
          .podcast-link:hover {
            background: var(--color-accent-subtle);
          }
        `;
}

export function getEpisodeDetailStyles(tokens: CreativeYouCssTokens): string {
  return `${part1(tokens)}
${part2()}`;
}
