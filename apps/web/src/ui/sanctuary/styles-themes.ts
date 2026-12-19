/**
 * Sanctuary Ambient, Midnight Theme & Responsive Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/sanctuary/styles-themes
 */

import type { SanctuaryCssTokens } from './types.js';

function part1(t: SanctuaryCssTokens): string {
  return `        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-md, 16px);
        padding: var(--space-sm, 12px) var(--space-md, 16px);
        background: var(--color-bg-elevated, ${t.cBgElevated});
        border: 1px solid var(--color-border-subtle, ${t.cWarm05});
        border-radius: var(--radius-md, 8px);
        cursor: pointer;
        text-align: left;
        transition: all ${t.d02} ease;
        width: 100%;
      }

      .sanctuary-practice-item:hover {
        background: var(--color-tonal-surfaceHover, ${t.cWarm04});
        border-color: var(--color-border-medium, ${t.cWarm10});
      }

      .sanctuary-practice-item:focus-visible {
        outline: 2px solid var(--color-accent-primary, ${t.cAccent});
        outline-offset: 2px;
      }

      .sanctuary-practice-item-content {
        flex: 1;
        min-width: 0;
      }

      .sanctuary-practice-item-name {
        display: block;
        font-size: ${t.fs14};
        font-weight: 500;
        color: var(--color-text-primary, ${t.cTextPrimary});
      }

      .sanctuary-practice-item-desc {
        display: block;
        font-size: ${t.fs12};
        color: var(--color-text-secondary); /* muted was 4.0:1 in midnight */
        margin-top: var(--space-2xs, 2px);
      }

      .sanctuary-practice-item-duration {
        font-size: ${t.fs11};
        color: var(--color-text-secondary); /* dimmed was 3.9:1 in midnight */
        white-space: nowrap;
      }

      /* ============================================
         AMBIENT BACKGROUND
         ============================================ */

      .sanctuary-ambient {
        position: absolute;
        inset: 0;
        pointer-events: none;
        overflow: hidden;
        z-index: -1;
      }

      .sanctuary-gradient {
        position: absolute;
        inset: 0;
        background: radial-gradient(
          ellipse at 30% 20%,
          var(--color-accent-subtle, ${t.cAccent04}) 0%,
          transparent 50%
        );
      }

      .sanctuary-particles {
        position: absolute;
        inset: 0;
        opacity: 0.3;
      }`;
}

function part2(t: SanctuaryCssTokens): string {
  return `
      /* ============================================
         DARK THEME OVERRIDES
         ============================================ */

      [data-theme="midnight"] .sanctuary-content {
        background: var(--color-bg-elevated, ${t.cDarkElevated});
      }

      [data-theme="midnight"] .sanctuary-section {
        background: ${t.cDarkSurface03};
        border-color: ${t.cDarkBorder08};
      }

      [data-theme="midnight"] .sanctuary-insight,
      [data-theme="midnight"] .sanctuary-quote,
      [data-theme="midnight"] .sanctuary-practice-item {
        background: ${t.cDarkSurface04};
        border-color: ${t.cDarkBorder08};
      }

      [data-theme="midnight"] .sanctuary-practice-card--recommended {
        background: linear-gradient(
          135deg,
          ${t.cDarkSurface04},
          ${t.cDarkGold08}
        );
        border-color: ${t.cDarkGold20};
      }

      /* ============================================
         RESPONSIVE
         ============================================ */

      @media (max-width: 768px) {
        .sanctuary-content {
          margin: var(--space-sm, 12px);
          max-height: 95vh;
          border-radius: var(--radius-xl, 16px);
        }

        .sanctuary-header {
          padding: var(--space-md, 16px);
        }

        .sanctuary-grid {
          padding: var(--space-md, 16px);
          gap: var(--space-md, 16px);
        }

        .sanctuary-practice-card--recommended {
          flex-direction: column;
          text-align: center;
        }

        .sanctuary-practice-meta {
          flex-direction: row;
          align-items: center;
        }
      }

      /* ============================================
         REDUCED MOTION
         ============================================ */

      @media (prefers-reduced-motion: reduce) {
        .sanctuary-insight {
          animation: none;
          opacity: 1;
        }

        .sanctuary-practice-card--recommended:hover,
        .sanctuary-practice-item:hover {
          transform: none;
        }
      }
    `;
}

export function getSanctuaryThemeStyles(t: SanctuaryCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
