/**
 * Base layout, wellbeing, and patterns styles for the Teaser Preview System.
 *
 * @module teaser-preview/styles-base
 */

import type { TeaserCssTokens } from './types.js';

function getTeaserChromeStyles(t: TeaserCssTokens): string {
  return `
      /* ============================================
         TEASER PREVIEW SYSTEM
         Forward-looking visualizations
      ============================================ */

      .teaser-preview {
        padding: var(--space-4);
        border-radius: var(--radius-lg, 12px);
        background: var(--color-background-elevated, ${t.cBgElevated});
        border: 1px solid var(--color-border, ${t.cBorder08});
      }

      .teaser-header {
        text-align: center;
        margin-bottom: var(--space-4);
      }

      .teaser-badge {
        display: inline-flex;
        align-items: center;
        gap: var(--space-1);
        padding: var(--space-1) var(--space-3);
        background: var(--persona-tint, ${t.cTint10});
        border-radius: var(--radius-full, 9999px);
        margin-bottom: var(--space-2);
      }

      .teaser-badge-icon {
        width: 14px;
        height: 14px;
        color: var(--color-accent-text);
      }

      .teaser-badge-icon svg {
        width: 100%;
        height: 100%;
      }

      .teaser-badge-text {
        font-size: ${t.fs065};
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.1em;
        color: var(--color-accent-text);
      }

      .teaser-title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: ${t.fs110};
        font-weight: 600;
        color: var(--color-text-primary, ${t.cTextPrimary});
        margin: 0 0 var(--space-1);
      }

      .teaser-message {
        font-size: ${t.fs085};
        color: var(--color-text-secondary, ${t.cTextSecondary});
        margin: 0;
        line-height: 1.4;
      }

      .teaser-unlock-hint {
        display: inline-flex;
        align-items: center;
        gap: var(--space-1);
        margin-top: var(--space-2);
        padding: var(--space-2) var(--space-3);
        background: var(--color-background-subtle, ${t.cBgSubtle03});
        border-radius: var(--radius-md, 8px);
      }

      .teaser-unlock-icon {
        width: 14px;
        height: 14px;
        color: var(--color-text-muted, ${t.cTextMuted});
      }

      .teaser-unlock-icon svg {
        width: 100%;
        height: 100%;
      }

      .teaser-unlock-text {
        font-size: ${t.fs075};
        color: var(--color-text-muted, ${t.cTextMuted});
      }

      .teaser-content {
        position: relative;
        margin-bottom: var(--space-4);
      }

      .teaser-content--preview {
        position: relative;
      }

      .teaser-content--preview::after {
        content: '';
        position: absolute;
        inset: 0;
        background: linear-gradient(
          to bottom,
          transparent 0%,
          transparent 60%,
          var(--color-background-elevated, ${t.cBgElevated}) 100%
        );
        pointer-events: none;
        border-radius: var(--radius-md, 8px);
      }

      .teaser-footer {
        text-align: center;
        border-top: 1px solid var(--color-border, ${t.cBorder05});
        padding-top: var(--space-3);
      }

      .teaser-cta {
        font-size: ${t.fs080};
        font-style: italic;
        color: var(--color-text-muted, ${t.cTextMuted});
        margin: 0;
      }
`;
}

function getWellbeingAndPatternsStyles(t: TeaserCssTokens): string {
  return `
      /* ==================== WELLBEING TEASER ==================== */

      .teaser-wellbeing {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        padding: var(--space-3);
        background: var(--color-background-subtle, ${t.cBgSubtle02});
        border-radius: var(--radius-md, 8px);
      }

      .teaser-score-card {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: var(--space-2);
      }

      .teaser-score-ring {
        position: relative;
        width: 80px;
        height: 80px;
      }

      .teaser-score-ring svg {
        transform: rotate(-90deg);
      }

      .teaser-score-value {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%);
        font-size: ${t.fs125};
        font-weight: 700;
        color: var(--color-accent-text);
      }

      .teaser-score-label {
        font-size: ${t.fs075};
        font-weight: 500;
        color: var(--color-text-muted, ${t.cTextMuted});
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .teaser-metrics {
        display: flex;
        flex-direction: column;
        gap: var(--space-2);
      }

      .teaser-metric {
        display: flex;
        align-items: center;
        gap: var(--space-2);
      }

      .teaser-metric-label {
        font-size: ${t.fs075};
        color: var(--color-text-secondary, ${t.cTextSecondary});
        width: 50px;
      }

      .teaser-metric-bar {
        flex: 1;
        height: 6px;
        background: var(--color-border, ${t.cBorder10});
        border-radius: var(--radius-full, 9999px);
        overflow: hidden;
      }

      .teaser-metric-fill {
        height: 100%;
        background: var(--persona-primary, ${t.cPersonaPrimary});
        border-radius: var(--radius-full, 9999px);
      }

      .teaser-trend {
        text-align: center;
      }

      .teaser-trend-chart {
        width: 100%;
        height: 40px;
      }

      .teaser-trend-label {
        font-size: ${t.fs070};
        color: var(--color-text-muted, ${t.cTextMuted});
      }

      /* ==================== PATTERNS TEASER ==================== */

      .teaser-patterns {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }

      .teaser-pattern-card {
        padding: var(--space-3);
        background: var(--color-background-subtle, ${t.cBgSubtle02});
        border-radius: var(--radius-md, 8px);
        border-left: 3px solid var(--persona-primary, ${t.cPersonaPrimary});
      }

      .teaser-pattern-card--faded {
        opacity: 0.6;
      }

      .teaser-pattern-type {
        font-size: ${t.fs065};
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.1em;
        color: var(--color-text-muted, ${t.cTextMuted});
      }

      .teaser-pattern-insight {
        font-size: ${t.fs085};
        font-style: italic;
        color: var(--color-text-primary, ${t.cTextPrimary});
        margin: var(--space-1) 0;
        line-height: 1.4;
      }

      .teaser-pattern-frequency {
        font-size: ${t.fs070};
        color: var(--color-text-muted, ${t.cTextMuted});
      }
`;
}

export function getTeaserBaseStyles(t: TeaserCssTokens): string {
  return `${getTeaserChromeStyles(t)}${getWellbeingAndPatternsStyles(t)}`;
}
