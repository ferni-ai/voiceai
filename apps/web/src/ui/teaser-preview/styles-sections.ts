/**
 * Trust insights, life context, team insights, and memories teaser styles.
 *
 * @module teaser-preview/styles-sections
 */

import type { TeaserCssTokens } from './types.js';

function getTrustAndLifeStyles(t: TeaserCssTokens): string {
  return `
      /* ==================== TRUST INSIGHTS TEASER ==================== */

      .teaser-trust {
        padding: var(--space-3);
        background: var(--color-background-subtle, ${t.cBgSubtle02});
        border-radius: var(--radius-md, 8px);
      }

      .teaser-trust-stats {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: var(--space-3);
        margin-bottom: var(--space-4);
      }

      .teaser-trust-stat {
        text-align: center;
      }

      .teaser-trust-stat-value {
        display: block;
        font-size: ${t.fs150};
        font-weight: 700;
        color: var(--color-accent-text);
      }

      .teaser-trust-stat-label {
        font-size: ${t.fs065};
        color: var(--color-text-muted, ${t.cTextMuted});
      }

      .teaser-trust-growth-title {
        font-size: ${t.fs075};
        font-weight: 500;
        color: var(--color-text-secondary, ${t.cTextSecondary});
        display: block;
        margin-bottom: var(--space-2);
      }

      .teaser-trust-tags {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-1);
      }

      .teaser-trust-tag {
        padding: var(--space-1) var(--space-2);
        background: var(--persona-tint, ${t.cTint10});
        border-radius: var(--radius-sm, 4px);
        font-size: ${t.fs070};
        color: var(--color-accent-text);
      }

      /* ==================== LIFE CONTEXT TEASER ==================== */

      .teaser-life {
        padding: var(--space-3);
        background: var(--color-background-subtle, ${t.cBgSubtle02});
        border-radius: var(--radius-md, 8px);
      }

      .teaser-life-domains {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
        margin-bottom: var(--space-3);
      }

      .teaser-life-domain {
        display: grid;
        grid-template-columns: auto 1fr auto;
        align-items: center;
        gap: var(--space-2);
      }

      .teaser-life-domain-icon {
        font-size: ${t.fs125};
      }

      .teaser-life-domain-name {
        font-size: ${t.fs080};
        font-weight: 500;
        color: var(--color-text-primary, ${t.cTextPrimary});
      }

      .teaser-life-domain-level {
        width: 80px;
        height: 6px;
        background: var(--color-border, ${t.cBorder10});
        border-radius: var(--radius-full, 9999px);
        overflow: hidden;
      }

      .teaser-life-domain-fill {
        height: 100%;
        width: var(--level);
        background: var(--persona-primary, ${t.cPersonaPrimary});
        border-radius: var(--radius-full, 9999px);
      }

      .teaser-life-domain-status {
        font-size: ${t.fs070};
        color: var(--color-text-muted, ${t.cTextMuted});
        grid-column: 2 / -1;
      }

      .teaser-life-insight {
        display: flex;
        align-items: flex-start;
        gap: var(--space-2);
        padding: var(--space-2);
        background: var(--persona-tint, ${t.cTint05});
        border-radius: var(--radius-sm, 4px);
      }

      .teaser-life-insight-icon {
        width: 16px;
        height: 16px;
        color: var(--color-accent-text);
        flex-shrink: 0;
      }

      .teaser-life-insight-icon svg {
        width: 100%;
        height: 100%;
      }

      .teaser-life-insight p {
        font-size: ${t.fs080};
        font-style: italic;
        color: var(--color-text-secondary, ${t.cTextSecondary});
        margin: 0;
        line-height: 1.4;
      }
`;
}

function getTeamAndMemoryStyles(t: TeaserCssTokens): string {
  return `
      /* ==================== TEAM INSIGHTS TEASER ==================== */

      .teaser-team-insights {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .teaser-team-insight {
        display: flex;
        gap: var(--space-3);
        padding: var(--space-3);
        background: var(--color-background-subtle, ${t.cBgSubtle02});
        border-radius: var(--radius-md, 8px);
      }

      .teaser-team-insight--faded {
        opacity: 0.5;
      }

      .teaser-team-avatar {
        width: 36px;
        height: 36px;
        border-radius: var(--radius-full, 9999px);
        flex-shrink: 0;
      }

      .teaser-team-avatar--maya { background: var(--color-maya, ${t.cMaya}); }
      .teaser-team-avatar--peter { background: var(--color-peter, ${t.cPeter}); }
      .teaser-team-avatar--nayan { background: var(--color-nayan, ${t.cNayan}); }

      .teaser-team-insight-content {
        flex: 1;
        min-width: 0;
      }

      .teaser-team-name {
        font-size: ${t.fs075};
        font-weight: 600;
        color: var(--color-text-primary, ${t.cTextPrimary});
        display: block;
        margin-bottom: var(--space-1);
      }

      .teaser-team-insight-content p {
        font-size: ${t.fs080};
        color: var(--color-text-secondary, ${t.cTextSecondary});
        margin: 0;
        line-height: 1.4;
      }

      /* ==================== MEMORIES TEASER ==================== */

      .teaser-memories {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .teaser-memory-card {
        padding: var(--space-3);
        background: var(--color-background-subtle, ${t.cBgSubtle02});
        border-radius: var(--radius-md, 8px);
      }

      .teaser-memory-card--faded {
        opacity: 0.5;
      }

      .teaser-memory-date {
        font-size: ${t.fs065};
        color: var(--color-text-muted, ${t.cTextMuted});
      }

      .teaser-memory-type {
        font-size: ${t.fs065};
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.1em;
        color: var(--color-accent-text);
        margin-left: var(--space-2);
      }

      .teaser-memory-content {
        font-size: ${t.fs085};
        font-style: italic;
        color: var(--color-text-primary, ${t.cTextPrimary});
        margin: var(--space-1) 0;
        line-height: 1.4;
      }

      .teaser-memory-persona {
        font-size: ${t.fs070};
        color: var(--color-text-muted, ${t.cTextMuted});
      }
`;
}

export function getTeaserSectionStyles(t: TeaserCssTokens): string {
  return `${getTrustAndLifeStyles(t)}${getTeamAndMemoryStyles(t)}`;
}
