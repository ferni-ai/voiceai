/**
 * Analytics Dashboard Base, Header, Overview & Chart Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module analytics-dashboard/styles-base
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { AnalyticsCssTokens } from './types.js';

function part1(t: AnalyticsCssTokens): string {
  return `
      /* ========================================================================
         ANALYTICS OVERLAY
         ======================================================================== */
      .analytics {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: var(--ma-rest, 21px);
        background: ${t.cBackdrop};
        opacity: 0;
        visibility: hidden;
        transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD}, visibility ${DURATION.SLOW}ms;
      }

      .analytics--visible {
        opacity: 1;
        visibility: visible;
      }

      .analytics__wrapper {
        width: 100%;
        max-width: clamp(476px, 90vw, 680px);
        max-height: 90vh;
        overflow-y: auto;
        background: var(--color-background-elevated);
        border: 1px solid var(--color-border-subtle, ${t.cBorderSubtle});
        border-radius: var(--radius-xl, 1.5rem);
        box-shadow: var(--shadow-2xl, 0 24px 48px ${t.cShadow});
      }

      /* ========================================================================
         HEADER
         ======================================================================== */
      .analytics__header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--ma-rest, 21px) var(--ma-silence, 34px);
        border-bottom: 1px solid var(--color-border-subtle, ${t.cBorderSubtle});
      }

      .analytics__title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0;
      }

      .analytics__actions {
        display: flex;
        gap: var(--space-2, 8px);
      }

      .analytics__export,
      .analytics__close {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 34px;
        height: 34px;
        padding: 0;
        background: var(--color-background-tertiary);
        border: none;
        border-radius: var(--radius-full, 9999px);
        color: var(--color-text-secondary);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .analytics__export:hover,
      .analytics__close:hover {
        background: var(--color-background-secondary);
        color: var(--color-text-primary);
      }

      .analytics__export svg,
      .analytics__close svg {
        width: 16px;
        height: 16px;
      }

      /* ========================================================================
         OVERVIEW CARDS
         ======================================================================== */
      .analytics__overview {
        display: grid;
        grid-template-columns: repeat(4, 1fr);
        gap: var(--ma-breath, 13px);
        padding: var(--ma-rest, 21px) var(--ma-silence, 34px);
      }

      @media (max-width: 600px) {
        .analytics__overview {
          grid-template-columns: repeat(2, 1fr);
        }
      }

      .analytics__card {
        text-align: center;
        padding: var(--ma-breath, 13px);
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg, 0.75rem);
      }

      .analytics__card-icon {
        width: 24px;
        height: 24px;
        margin: 0 auto var(--space-2, 8px);
        color: var(--color-accent-primary);
      }

      .analytics__card-icon svg {
        width: 100%;
        height: 100%;
      }`;
}

function part2(t: AnalyticsCssTokens): string {
  return `
      .analytics__card-value {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-text-primary);
      }

      .analytics__card-label {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
      }

      /* ========================================================================
         CHARTS
         ======================================================================== */
      .analytics__charts {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: var(--ma-rest, 21px);
        padding: var(--ma-rest, 21px) var(--ma-silence, 34px);
      }

      @media (max-width: 600px) {
        .analytics__charts {
          grid-template-columns: 1fr;
        }
      }

      .analytics__chart-section {
        background: var(--color-background-secondary);
        border-radius: var(--radius-lg, 0.75rem);
        padding: var(--ma-breath, 13px);
      }

      .analytics__chart-section h3 {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary);
        margin: 0 0 var(--ma-breath, 13px) 0;
      }

      .analytics__chart-empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        text-align: center;
        padding: var(--ma-rest, 21px);
        min-height: 100px;
      }

      .analytics__empty-icon {
        color: var(--color-text-muted);
        opacity: 0.5;
        margin-bottom: var(--space-2, 8px);
      }

      .analytics__empty-title {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-secondary);
        margin: 0 0 var(--space-1, 4px) 0;
      }

      .analytics__empty-hint {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted);
        margin: 0;
      }

      .analytics__mood-chart,
      .analytics__streak-chart {
        display: flex;
        align-items: flex-end;
        gap: 4px;
        height: 100px;
      }

      .analytics__mood-bar,
      .analytics__streak-bar {
        flex: 1;
        display: flex;
        flex-direction: column;
        align-items: center;
        height: 100%;
      }

      .analytics__mood-bar-fill,
      .analytics__streak-bar-fill {
        width: 100%;
        height: 0;
        background: var(--bar-color, var(--color-accent-primary));
        border-radius: var(--radius-sm, 0.25rem) var(--radius-sm, 0.25rem) 0 0;
        transition: height ${DURATION.CELEBRATION}ms ${EASING.SPRING};
        transition-delay: var(--bar-delay, ${t.d0});
      }

      .analytics__streak-bar-fill {
        background: var(--color-accent-primary);
      }

      .analytics__mood-bar-label,
      .analytics__streak-bar-label {
        margin-top: var(--space-1, 4px);
        font-family: var(--font-body);
        font-size: ${t.fs1};
        color: var(--color-text-muted);
      }`;
}

export function getAnalyticsBaseStyles(t: AnalyticsCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
