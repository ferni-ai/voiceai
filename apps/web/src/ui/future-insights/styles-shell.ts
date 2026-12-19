/**
 * Shell, header, intro, and timeline styles for Future Insights UI.
 *
 * @module ui/future-insights/styles-shell
 */

import type { FutureInsightsCssTokens } from './types.js';

export function getFutureInsightsShellStyles(tokens: FutureInsightsCssTokens): string {
  return getModalIntroStyles(tokens) + getTimelineStyles(tokens);
}

function getModalIntroStyles(tokens: FutureInsightsCssTokens): string {
  return `
    /* ============================================
       FUTURE INSIGHTS MODAL
       Forward-looking vision of relationship depth
    ============================================ */

    .future-insights-modal {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: var(--space-4);
    }

    .future-insights-backdrop {
      position: absolute;
      inset: 0;
      background: ${tokens.backdropBg};
    }

    .future-insights-content {
      position: relative;
      width: 100%;
      max-width: 520px;
      max-height: 85vh;
      background: ${tokens.elevatedBg};
      border-radius: var(--radius-2xl, 24px);
      box-shadow: var(--shadow-2xl);
      overflow-y: auto;
      overflow-x: hidden;
    }

    /* Header */
    .future-insights-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      padding: var(--space-6) var(--space-6) var(--space-4);
      position: sticky;
      top: 0;
      background: ${tokens.elevatedBg};
      z-index: 10;
    }

    .future-insights-eyebrow {
      font-size: ${tokens.fs065};
      font-weight: 600;
      letter-spacing: 0.15em;
      text-transform: uppercase;
      color: var(--color-accent-text);
      margin-bottom: var(--space-1);
      display: block;
    }

    .future-insights-title {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: ${tokens.fs150};
      font-weight: 600;
      color: ${tokens.textPrimary};
      margin: 0;
      line-height: 1.2;
    }

    .future-insights-close {
      width: 32px;
      height: 32px;
      border: none;
      background: ${tokens.bgSubtle05};
      border-radius: var(--radius-full, 9999px);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background ${tokens.durFast};
      flex-shrink: 0;
    }

    .future-insights-close svg {
      width: 16px;
      height: 16px;
      color: ${tokens.textSecondary};
    }

    .future-insights-close:hover {
      background: ${tokens.bgHover};
    }

    /* Intro */
    .future-insights-intro {
      padding: 0 var(--space-6) var(--space-4);
      display: flex;
      align-items: center;
      gap: var(--space-4);
    }

    .future-insights-intro__text {
      flex: 1;
      font-size: ${tokens.fs090};
      color: ${tokens.textSecondary};
      line-height: 1.5;
      margin: 0;
    }

    .future-insights-intro__current {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: var(--space-3) var(--space-4);
      background: ${tokens.personaTint10};
      border-radius: var(--radius-lg, 12px);
    }

    .future-insights-intro__days {
      font-size: ${tokens.fs175};
      font-weight: 700;
      color: var(--color-accent-text);
      line-height: 1;
    }

    .future-insights-intro__label {
      font-size: ${tokens.fs065};
      font-weight: 500;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: ${tokens.textMuted};
      margin-top: var(--space-1);
    }`;
}

function getTimelineStyles(tokens: FutureInsightsCssTokens): string {
  return `

    /* Timeline */
    .future-insights-timeline {
      display: flex;
      justify-content: space-between;
      padding: var(--space-6) var(--space-6) var(--space-4);
      position: relative;
    }

    .future-insights-timeline__line {
      position: absolute;
      top: 50%;
      left: var(--space-10);
      right: var(--space-10);
      height: 2px;
      background: linear-gradient(
        to right,
        ${tokens.personaPrimary},
        ${tokens.border10}
      );
      transform: translateY(-50%);
      z-index: 0;
    }

    .future-insights-timeline__node {
      position: relative;
      z-index: 1;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-2);
      background: none;
      border: none;
      cursor: pointer;
      padding: var(--space-2);
      transition: transform ${tokens.durFast};
    }

    .future-insights-timeline__node:hover {
      transform: translateY(-2px);
    }

    .future-insights-timeline__icon {
      width: 40px;
      height: 40px;
      border-radius: var(--radius-full, 9999px);
      background: ${tokens.elevatedBg};
      border: 2px solid ${tokens.border10};
      display: flex;
      align-items: center;
      justify-content: center;
      transition: all ${tokens.durNormal} var(--ease-spring);
    }

    .future-insights-timeline__icon svg {
      width: 18px;
      height: 18px;
      color: ${tokens.textMuted};
      transition: color ${tokens.durFast};
    }

    .future-insights-timeline__node.active .future-insights-timeline__icon {
      background: ${tokens.personaPrimary};
      border-color: ${tokens.personaPrimary};
      transform: scale(1.1);
      box-shadow: ${tokens.activeNodeShadow};
    }

    .future-insights-timeline__node.active .future-insights-timeline__icon svg {
      color: white;
    }

    .future-insights-timeline__node.unlocked .future-insights-timeline__icon {
      border-color: ${tokens.personaPrimary};
    }

    .future-insights-timeline__node.unlocked .future-insights-timeline__icon svg {
      color: var(--color-accent-text);
    }

    .future-insights-timeline__label {
      font-size: ${tokens.fs070};
      font-weight: 500;
      color: ${tokens.textMuted};
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .future-insights-timeline__node.active .future-insights-timeline__label {
      color: var(--color-accent-text);
      font-weight: 600;
    }`;
}
