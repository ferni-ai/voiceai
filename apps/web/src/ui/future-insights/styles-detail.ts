/**
 * Horizon detail, cards, navigation, footer, and responsive styles for Future Insights UI.
 *
 * @module ui/future-insights/styles-detail
 */

import type { FutureInsightsCssTokens } from './types.js';

export function getFutureInsightsDetailStyles(tokens: FutureInsightsCssTokens): string {
  return getHorizonCardStyles(tokens) + getNavFooterStyles(tokens);
}

function getHorizonCardStyles(tokens: FutureInsightsCssTokens): string {
  return `

    /* Horizon Detail */
    .future-insights-horizon-detail {
      padding: 0 var(--space-6);
      transition: opacity ${tokens.durFast};
    }

    .future-insights-horizon-detail.transitioning {
      opacity: 0;
    }

    .future-insights-horizon__header {
      text-align: center;
      margin-bottom: var(--space-4);
    }

    .future-insights-horizon__title {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: ${tokens.fs125};
      font-weight: 600;
      color: ${tokens.textPrimary};
      margin: 0 0 var(--space-1);
    }

    .future-insights-horizon__tagline {
      font-size: ${tokens.fs090};
      color: ${tokens.textSecondary};
      margin: 0 0 var(--space-2);
    }

    .future-insights-horizon__badge {
      display: inline-block;
      padding: var(--space-1) var(--space-3);
      font-size: ${tokens.fs070};
      font-weight: 500;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      background: ${tokens.bgSubtle05};
      border-radius: var(--radius-full, 9999px);
      color: ${tokens.textMuted};
    }

    .future-insights-horizon__badge--unlocked {
      background: ${tokens.personaTint10};
      color: var(--color-accent-text);
    }

    /* Insight Cards */
    .future-insights-insights {
      display: flex;
      flex-direction: column;
      gap: var(--space-3);
    }

    .future-insights-card {
      display: flex;
      gap: var(--space-3);
      padding: var(--space-4);
      background: ${tokens.bgSubtle02};
      border-radius: var(--radius-lg, 12px);
      border: 1px solid ${tokens.border05};
      opacity: 0;
      animation: futureInsightCardIn ${tokens.durSlow} var(--ease-spring) forwards;
    }

    @keyframes futureInsightCardIn {
      from {
        opacity: 0;
        transform: translateY(8px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    .future-insights-card--unlocked {
      background: ${tokens.personaTint05};
      border-color: ${tokens.personaPrimary20};
    }

    .future-insights-card__icon {
      width: 36px;
      height: 36px;
      border-radius: var(--radius-md, 8px);
      background: ${tokens.elevatedBg};
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
    }

    .future-insights-card__icon svg {
      width: 18px;
      height: 18px;
      color: var(--color-accent-text);
    }

    .future-insights-card__content {
      flex: 1;
      min-width: 0;
    }

    .future-insights-card__capability {
      font-size: ${tokens.fs065};
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: ${tokens.textMuted};
      margin-bottom: var(--space-1);
      display: block;
    }

    .future-insights-card__preview {
      font-size: ${tokens.fs090};
      font-weight: 500;
      color: ${tokens.textPrimary};
      margin: 0 0 var(--space-2);
    }

    .future-insights-card__example {
      font-size: ${tokens.fs080};
      font-style: italic;
      color: ${tokens.textSecondary};
      margin: 0;
      padding-left: var(--space-3);
      border-left: 2px solid ${tokens.personaPrimary30};
    }`;
}

function getNavFooterStyles(tokens: FutureInsightsCssTokens): string {
  return `

    /* Navigation */
    .future-insights-nav {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-4);
      padding: var(--space-4) var(--space-6);
    }

    .future-insights-nav__btn {
      width: 36px;
      height: 36px;
      border: none;
      background: ${tokens.bgSubtle05};
      border-radius: var(--radius-full, 9999px);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background ${tokens.durFast};
    }

    .future-insights-nav__btn:hover {
      background: ${tokens.bgHover};
    }

    .future-insights-nav__btn svg {
      width: 18px;
      height: 18px;
      color: ${tokens.textSecondary};
    }

    .future-insights-nav__dots {
      display: flex;
      gap: var(--space-2);
    }

    .future-insights-nav__dot {
      width: 8px;
      height: 8px;
      border: none;
      border-radius: var(--radius-full, 9999px);
      background: ${tokens.border15};
      cursor: pointer;
      padding: 0;
      transition: all ${tokens.durFast};
    }

    .future-insights-nav__dot:hover {
      background: ${tokens.textMuted};
    }

    .future-insights-nav__dot.active {
      width: 20px;
      background: ${tokens.personaPrimary};
    }

    /* Footer */
    .future-insights-footer {
      padding: var(--space-4) var(--space-6) var(--space-6);
      text-align: center;
      border-top: 1px solid ${tokens.border05};
    }

    .future-insights-footer__cta {
      font-size: ${tokens.fs085};
      color: ${tokens.textSecondary};
      margin: 0;
    }

    .future-insights-footer__cta strong {
      color: var(--color-accent-text);
      cursor: pointer;
    }

    /* Mobile Responsive */
    @media (max-width: 480px) {
      .future-insights-content {
        max-height: 90vh;
        border-radius: var(--radius-xl, 20px) var(--radius-xl, 20px) 0 0;
        margin-top: auto;
      }

      .future-insights-intro {
        flex-direction: column;
        text-align: center;
      }

      .future-insights-timeline__icon {
        width: 32px;
        height: 32px;
      }

      .future-insights-timeline__icon svg {
        width: 14px;
        height: 14px;
      }

      .future-insights-timeline__label {
        font-size: ${tokens.fs060};
      }
    }

    /* Reduced motion */
    @media (prefers-reduced-motion: reduce) {
      .future-insights-card {
        animation: none;
        opacity: 1;
      }

      .future-insights-timeline__node,
      .future-insights-timeline__icon,
      .future-insights-nav__dot {
        transition: none;
      }
    }
  `;
}
