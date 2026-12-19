/**
 * Sanctuary Practices & Category Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/sanctuary/styles-practices
 */

import type { SanctuaryCssTokens } from './types.js';

function part1(t: SanctuaryCssTokens): string {
  return `
      /* ============================================
         INSPIRATION / QUOTES
         ============================================ */

      .sanctuary-quote {
        padding: var(--space-md, 16px);
        background: var(--color-bg-elevated, ${t.cBgElevated});
        border-radius: var(--radius-md, 8px);
        border-left: 3px solid var(--color-accent-primary, ${t.cAccent});
        margin: var(--space-sm, 8px) 0;
      }

      .sanctuary-quote.nudge {
        border-left-color: var(--color-ferni, ${t.cFerni});
        background: ${t.cFerni04};
      }

      .sanctuary-quote-text {
        font-family: var(--font-narrative, 'EB Garamond', Georgia, serif);
        font-size: ${t.fs14};
        font-style: italic;
        color: var(--color-text-secondary, ${t.cTextSecondary});
        line-height: 1.6;
        margin: 0;
      }

      .sanctuary-quote-source {
        display: block;
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: ${t.fs11};
        font-style: normal;
        color: var(--color-text-secondary); /* muted was 4.0:1 in midnight */
        margin-top: var(--space-sm, 8px);
      }

      /* ============================================
         MAIN CONTENT (Practices)
         ============================================ */

      .sanctuary-main {
        display: flex;
        flex-direction: column;
        gap: var(--space-lg, 24px);
      }

      /* ============================================
         RECOMMENDED PRACTICE
         ============================================ */

      .sanctuary-recommended {
        position: relative;
      }

      .sanctuary-recommended-badge {
        display: inline-flex;
        align-items: center;
        gap: var(--space-xs, 6px);
        padding: var(--space-xs, 6px) var(--space-sm, 10px);
        background: var(--color-accent-subtle, ${t.cAccent08});
        border-radius: var(--radius-full, 50px);
        color: var(--color-accent-primary, ${t.cAccent});
        font-size: ${t.fs11};
        font-weight: 600;
        margin-bottom: var(--space-sm, 12px);
      }
      [data-theme="midnight"] .sanctuary-recommended-badge { color: var(--color-text-primary); } /* 4.4:1 on its tint */

      .sanctuary-practice-card--recommended {
        display: flex;
        align-items: center;
        gap: var(--space-md, 16px);
        padding: var(--space-lg, 20px);
        background: linear-gradient(
          135deg,
          var(--color-bg-elevated, ${t.cBgElevated}),
          var(--color-accent-subtle, ${t.cAccent04})
        );
        border: 1px solid var(--color-accent-glow, ${t.cAccent15});
        border-radius: var(--radius-lg, 12px);
        cursor: pointer;
        transition: all ${t.d03} ease;
        text-align: left;
        width: 100%;
      }

      .sanctuary-practice-card--recommended:hover {
        transform: translateY(-2px);
        box-shadow: ${t.shRecHover};
        border-color: var(--color-accent-primary, ${t.cAccent});
      }

      .sanctuary-practice-card--recommended:focus-visible {
        outline: 2px solid var(--color-accent-primary, ${t.cAccent});
        outline-offset: 2px;
      }

      .sanctuary-practice-icon {
        flex-shrink: 0;
        width: 48px;
        height: 48px;
        display: flex;
        align-items: center;
        justify-content: center;
        border-radius: var(--radius-lg, 12px);
        color: white;
      }

      .sanctuary-practice-content {
        flex: 1;`;
}

function part2(t: SanctuaryCssTokens): string {
  return `        min-width: 0;
      }

      .sanctuary-practice-name {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: ${t.fs16};
        font-weight: 600;
        color: var(--color-text-primary, ${t.cTextPrimary});
        margin: 0 0 var(--space-2xs, 4px) 0;
      }

      .sanctuary-practice-desc {
        font-size: ${t.fs13};
        color: var(--color-text-secondary, ${t.cTextSecondary});
        line-height: 1.4;
        margin: 0;
      }

      .sanctuary-practice-reason {
        display: block;
        font-size: ${t.fs11};
        color: var(--color-accent-primary, ${t.cAccent});
        margin-top: var(--space-xs, 6px);
      }

      .sanctuary-practice-meta {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: var(--space-xs, 6px);
      }

      .sanctuary-practice-duration {
        font-size: ${t.fs11};
        color: var(--color-text-muted, ${t.cTextMuted});
      }

      .sanctuary-practice-start {
        padding: var(--space-xs, 6px) var(--space-md, 12px);
        background: var(--color-accent-primary, ${t.cAccent});
        color: var(--color-text-on-accent);
        font-size: ${t.fs12};
        font-weight: 600;
        border-radius: var(--radius-full, 50px);
        transition: all ${t.d02} ease;
      }

      .sanctuary-practice-card--recommended:hover .sanctuary-practice-start {
        background: var(--color-accent-hover, ${t.cAccentHover});
      }

      /* ============================================
         PRACTICE CATEGORIES
         ============================================ */

      .sanctuary-categories {
        display: flex;
        flex-direction: column;
        gap: var(--space-lg, 24px);
      }

      .sanctuary-category {
        padding: var(--space-md, 16px);
        background: var(--color-tonal-surface1, ${t.cWarm02});
        border-radius: var(--radius-lg, 12px);
        border: 1px solid var(--color-border-subtle, ${t.cWarm05});
      }

      .sanctuary-category-header {
        display: flex;
        align-items: center;
        gap: var(--space-sm, 12px);
        margin-bottom: var(--space-md, 16px);
        padding-bottom: var(--space-sm, 12px);
        border-bottom: 1px solid var(--color-border-subtle, ${t.cWarm05});
      }

      .sanctuary-category-icon {
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .sanctuary-category-info {
        flex: 1;
      }

      .sanctuary-category-name {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: ${t.fs14};
        font-weight: 600;
        color: var(--color-text-primary, ${t.cTextPrimary});
        margin: 0;
      }

      .sanctuary-category-desc {
        font-size: ${t.fs12};
        color: var(--color-text-muted, ${t.cTextMuted});
        margin: 0;
      }

      .sanctuary-practice-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-sm, 8px);
      }

      .sanctuary-practice-item {`;
}

export function getSanctuaryPracticeStyles(t: SanctuaryCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
