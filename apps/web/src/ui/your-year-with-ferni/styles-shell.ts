/**
 * Shell, Header & Stats Styles for "Your Year with Ferni"
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module ui/your-year-with-ferni/styles-shell
 */

import type { YourYearCssTokens } from './types.js';

function shellLayoutStyles(t: YourYearCssTokens): string {
  return `
      /* ============================================
         YOUR YEAR WITH FERNI - Brand Compliant Styles
         Per brand-book.html and master-tokens.css
         ============================================ */

      .your-year-overlay {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 0;
      }

      /* Backdrop: Warm overlay per brand guidelines */
      .your-year-backdrop {
        position: absolute;
        inset: 0;
        background: ${t.backdropBg};
        backdrop-filter: blur(20px);
        -webkit-backdrop-filter: blur(20px);
      }

      .your-year-modal {
        position: relative;
        width: 90%;
        max-width: 800px;
        max-height: 85vh;
        background: ${t.bgElevated};
      }

      .your-year-modal--empty {
        max-width: 500px;
        max-height: 500px;
      }

      .your-year-content--empty {
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-8, 32px);
        min-height: 200px;
      }

      /* No scale(0.9)/opacity 0 here: animateIn animates the modal, not this box (it stayed invisible) */
      .your-year-modal--empty .your-year-content {
        background: var(--color-background-elevated);
        color: var(--color-text-primary);
        border: 1px solid var(--color-border-subtle);
        border-radius: var(--radius-2xl, 24px);
        overflow: hidden;
      }

      /* Close button - Top right */
      .your-year-close {
        position: absolute;
        top: var(--space-4, 16px);
        inset-inline-end: var(--space-4, 16px);
        width: 44px;
        height: 44px;
        border: none;
        background: ${t.bgTertiary};
        border-radius: var(--radius-full, 9999px);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background ${t.durFast} ${t.easeOutFallback};
        z-index: 1;
      }

      .your-year-close:hover {
        background: ${t.bgSecondary};
      }

      .your-year-close:focus-visible {
        outline: none;
        box-shadow: ${t.focusRing};
      }

      .your-year-close svg {
        color: ${t.textSecondary};
        width: 20px;
        height: 20px;
      }`;
}

function headerAndStatsStyles(t: YourYearCssTokens): string {
  return `

      /* Header: Cream background with Ferni avatar, per other modal patterns */
      .your-year-header {
        padding: var(--space-8, 32px) var(--space-8, 32px) var(--space-6, 24px);
        text-align: center;
        background: ${t.bgElevated};
        border-bottom: 1px solid ${t.borderSubtle};
        position: relative;
      }

      /* Ferni avatar at top of header */
      .your-year-avatar {
        width: 64px;
        height: 64px;
        margin: 0 auto var(--space-4, 16px);
      }

      /* Eyebrow: Brand typography spec - accent color on cream */
      .your-year-eyebrow {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-semibold, 600);
        letter-spacing: var(--tracking-widest, 0.1em);
        text-transform: uppercase;
        color: var(--color-ferni-on-surface);
        margin-bottom: var(--space-2, 8px);
        display: block;
      } [data-theme="midnight"] .your-year-eyebrow { color: var(--color-text-secondary); } /* ferni green was 2.1:1 */

      /* Title: Plus Jakarta Sans, dark text */
      .your-year-title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: clamp(var(--text-xl, 1.5rem), 4vw, var(--text-2xl, 2rem));
        font-weight: var(--font-bold, 700);
        letter-spacing: var(--tracking-tight, -0.015em);
        line-height: var(--leading-tight, 1.15);
        color: ${t.textPrimary};
        margin: 0 0 var(--space-3, 12px);
      }

      /* Subtitle: Inter, secondary text */
      .your-year-subtitle {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-normal, 400);
        color: ${t.textSecondary};
        line-height: var(--leading-normal, 1.5);
        max-width: 400px;
        margin: 0 auto;
      }

      .your-year-content {
        padding: var(--space-6, 24px);
        overflow-y: auto;
        max-height: calc(85vh - 160px);
        background: ${t.bgPrimary};
      }

      /* Stats Grid */
      .your-year-stats {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: var(--space-4, 16px);
        margin-bottom: var(--space-6, 24px);
      }

      /* With no dreams tracked there is one card: let it fill the row */
      .your-year-stats > .your-year-stat-card:only-child {
        grid-column: 1 / -1;
      }

      /* Stat Cards: Brand-compliant card style */
      .your-year-stat-card {
        text-align: center;
        padding: var(--space-5, 20px) var(--space-4, 16px);
        background: ${t.bgElevated};
        border: 1px solid ${t.borderSubtle};
        border-radius: var(--radius-lg, 12px);
        box-shadow: ${t.shadowSm};
      }

      .your-year-stat-value {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-xl, 1.5rem);
        font-weight: var(--font-bold, 700);
        color: var(--color-ferni-on-surface);
        line-height: var(--leading-tight, 1.15);
      }

      .your-year-stat-label {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-semibold, 600);
        color: ${t.textPrimary};
        margin-top: var(--space-1, 4px);
      }

      .your-year-stat-subtext {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: ${t.fs11};
        color: ${t.textMuted};
        margin-top: var(--space-1, 4px);
      }

      /* Sections */
      .your-year-section {
        margin-bottom: var(--space-6, 24px);
      }

      /* Section Titles: Brand typography spec */
      .your-year-section-title {
        font-family: var(--font-body, 'Inter', sans-serif);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-semibold, 600);
        color: ${t.textTertiary};
        margin-bottom: var(--space-3, 12px);
        text-transform: uppercase;
        letter-spacing: var(--tracking-wider, 0.05em);
      }`;
}

export function getYourYearShellStyles(tokens: YourYearCssTokens): string {
  return shellLayoutStyles(tokens) + headerAndStatsStyles(tokens);
}
