/**
 * Sanctuary Overlay, Header, Sidebar & Insights Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module ui/sanctuary/styles-layout
 */

import type { SanctuaryCssTokens } from './types.js';

function part1(t: SanctuaryCssTokens): string {
  return `
      /* ============================================
         THE SANCTUARY - Immersive Guided Practices
         ============================================ */

      .sanctuary-overlay {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-utility-backdrop, ${t.cBackdrop});
        backdrop-filter: blur(var(--glass-blur-heavy));
        -webkit-backdrop-filter: blur(var(--glass-blur-heavy));
        overflow: hidden;
      }

      .sanctuary-content {
        position: relative;
        width: 100%;
        max-width: 1000px;
        max-height: 90vh;
        margin: var(--space-lg, 24px);
        background: var(--color-bg-elevated, ${t.cBgElevated});
        border-radius: var(--radius-2xl, 20px);
        box-shadow: ${t.shContent};
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }

      /* ============================================
         HEADER
         ============================================ */

      .sanctuary-header {
        position: relative;
        padding: var(--space-lg, 24px) var(--space-xl, 32px);
        background: linear-gradient(
          to bottom,
          var(--color-bg-elevated, ${t.cBgElevated}),
          transparent
        );
        border-bottom: 1px solid var(--color-border-subtle, ${t.cWarm05});
      }

      .sanctuary-close {
        position: absolute;
        top: var(--space-md, 16px);
        inset-inline-end: var(--space-md, 16px);
        width: 40px;
        height: 40px;
        border: none;
        background: var(--color-tonal-surface2, ${t.cWarm04});
        border-radius: var(--radius-full, 50%);
        color: var(--color-text-muted, ${t.cTextMuted});
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: all ${t.d02} ease;
      }

      .sanctuary-close:hover {
        background: var(--color-tonal-surface3, ${t.cWarm08});
        color: var(--color-text-primary, ${t.cTextPrimary});
      }

      .sanctuary-close:focus-visible {
        outline: 2px solid var(--color-accent-primary, ${t.cAccent});
        outline-offset: 2px;
      }

      .sanctuary-greeting {
        text-align: center;
        padding: var(--space-md, 16px) 0;
      }

      .sanctuary-time {
        display: block;
        font-size: ${t.fs11};
        font-weight: 500;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--color-text-muted, ${t.cTextMuted});
        margin-bottom: var(--space-xs, 4px);
      }

      .sanctuary-title {
        font-family: var(--font-narrative, 'EB Garamond', Georgia, serif);
        font-size: clamp(1.75rem, 4vw, 2.5rem);
        font-weight: 400;
        font-style: italic;
        color: var(--color-text-primary, ${t.cTextPrimary});
        line-height: 1.2;
        margin: 0;
      }

      /* ============================================
         GRID LAYOUT
         ============================================ */

      .sanctuary-grid {
        display: grid;
        grid-template-columns: 320px 1fr;
        gap: var(--space-lg, 24px);
        padding: var(--space-lg, 24px);
        overflow-y: auto;`;
}

function part2(t: SanctuaryCssTokens): string {
  return `        flex: 1;
      }

      @media (max-width: 768px) {
        .sanctuary-grid {
          grid-template-columns: 1fr;
        }
      }

      /* ============================================
         SIDEBAR (Insights + Inspiration)
         ============================================ */

      .sanctuary-sidebar {
        display: flex;
        flex-direction: column;
        gap: var(--space-lg, 24px);
      }

      .sanctuary-section {
        padding: var(--space-md, 16px);
        background: var(--color-tonal-surface1, ${t.cWarm02});
        border-radius: var(--radius-lg, 12px);
        border: 1px solid var(--color-border-subtle, ${t.cWarm05});
      }

      .sanctuary-section-header {
        margin-bottom: var(--space-md, 16px);
      }

      .sanctuary-eyebrow {
        display: block;
        font-size: ${t.fs10};
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.1em;
        color: var(--color-accent-primary, ${t.cAccent});
        margin-bottom: var(--space-2xs, 4px);
      }

      .sanctuary-section-title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: ${t.fs14};
        font-weight: 500;
        color: var(--color-text-secondary, ${t.cTextSecondary});
        margin: 0;
      }

      /* ============================================
         INSIGHTS
         ============================================ */

      .sanctuary-insight-list {
        display: flex;
        flex-direction: column;
        gap: var(--space-sm, 12px);
      }

      .sanctuary-insight {
        display: flex;
        gap: var(--space-sm, 12px);
        padding: var(--space-sm, 12px);
        background: var(--color-bg-elevated, ${t.cBgElevated});
        border-radius: var(--radius-md, 8px);
        border: 1px solid var(--color-border-subtle, ${t.cWarm05});
        animation: sanctuaryFadeIn ${t.d05} ease-out forwards;
        opacity: 0;
      }

      @keyframes sanctuaryFadeIn {
        from {
          opacity: 0;
          transform: translateY(8px);
        }
        to {
          opacity: 1;
          transform: translateY(0);
        }
      }

      .sanctuary-insight-icon {
        flex-shrink: 0;
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-accent-subtle, ${t.cAccent08});
        border-radius: var(--radius-md, 8px);
        color: var(--color-accent-primary, ${t.cAccent});
      }

      .sanctuary-insight-content {
        flex: 1;
        min-width: 0;
      }

      .sanctuary-insight-title {
        font-size: ${t.fs13};
        font-weight: 600;
        color: var(--color-text-primary, ${t.cTextPrimary});
        margin: 0 0 var(--space-2xs, 4px) 0;
      }

      .sanctuary-insight-desc {
        font-size: ${t.fs12};
        color: var(--color-text-secondary); /* muted was 4.0:1 in midnight */
        line-height: 1.5;
        margin: 0;
      }`;
}

export function getSanctuaryLayoutStyles(t: SanctuaryCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
