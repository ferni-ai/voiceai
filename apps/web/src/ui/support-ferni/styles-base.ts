/**
 * Support Ferni Base, Card & Header Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module support-ferni/styles-base
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { SupportCssTokens } from './types.js';

function part1(t: SupportCssTokens): string {
  return `
    /* Keyframes - Pixar-inspired animations */
    @keyframes support-ferni-card-enter {
      0% {
        opacity: 0;
        transform: scale(0.94) translateY(12px);
      }
      40% {
        opacity: 1;
        transform: scale(1.02) translateY(-4px);
      }
      100% {
        transform: scale(1) translateY(0);
      }
    }

    @keyframes support-ferni-item-reveal {
      0% {
        opacity: 0;
        transform: translateY(8px);
      }
      100% {
        opacity: 1;
        transform: translateY(0);
      }
    }

    @keyframes support-ferni-icon-breathe {
      0%, 100% {
        transform: scale(1);
      }
      50% {
        transform: scale(1.03);
      }
    }

    /* Overlay */
    .support-ferni-overlay {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: var(--space-4, 16px);
      opacity: 0;
      pointer-events: none;
      transition: opacity ${DURATION.MODERATE}ms ${EASING.GENTLE};
    }

    .support-ferni-overlay--open {
      opacity: 1;
      pointer-events: auto;
    }

    .support-ferni-backdrop {
      position: absolute;
      inset: 0;
      background: ${t.backdrop};
    }

    /* Card with Pixar-inspired entry */
    .support-ferni-card {
      position: relative;
      background: ${t.cardBg};
      border: 1px solid ${t.cardBorder};
      border-radius: var(--radius-xl, 20px);
      box-shadow: ${t.cardShadow};
      max-width: clamp(364px, 90vw, 520px);
      width: 100%;
      max-height: 90vh;
      overflow-y: auto;
      padding: var(--space-8, 32px);
      transform: scale(0.94) translateY(12px);
      opacity: 0;
    }

    .support-ferni-overlay--open .support-ferni-card {
      opacity: 1; /* Fallback in case animation fails */
      transform: scale(1) translateY(0); /* Fallback in case animation fails */
      animation: support-ferni-card-enter ${t.durCardEnter} ${EASING.SPRING} forwards;
    }

    /* Subtle paper texture overlay */
    .support-ferni-card::before {
      content: '';
      position: absolute;
      inset: 0;
      border-radius: inherit;
      background: url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
      opacity: 0.018;
      mix-blend-mode: overlay;
      pointer-events: none;
    }

    .support-ferni-close {
      position: absolute;
      top: var(--space-4, 16px);
      right: var(--space-4, 16px);
      width: 44px;
      height: 44px;
      border: none;
      background: ${t.closeBg};
      border-radius: var(--radius-full, 9999px);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: ${t.closeColor};
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
    }

    .support-ferni-close:hover {
      background: var(--color-background-tertiary);
      color: var(--color-text-primary);
    }

    .support-ferni-close:focus {
      outline: none;
      box-shadow: ${t.focusRingShadow};
    }

    .support-ferni-close svg {
      width: 20px;
      height: 20px;
    }

`;
}

function part2(t: SupportCssTokens): string {
  return `    /* Header */
    .support-ferni-header {
      text-align: center;
      margin-bottom: var(--space-6, 24px);
    }

    .support-ferni-icon {
      width: 64px;
      height: 64px;
      margin: 0 auto var(--space-3, 12px);
      padding: var(--space-4, 16px);
      background: linear-gradient(135deg, var(--persona-tint), transparent);
      border-radius: var(--radius-full);
      color: var(--color-accent-text);
      animation: support-ferni-icon-breathe ${t.durBreathe} ease-in-out infinite;
    }

    .support-ferni-icon svg {
      width: 100%;
      height: 100%;
    }

    .support-ferni-eyebrow {
      display: block;
      font-size: ${t.fs08125};
      font-weight: 500;
      letter-spacing: 0.04em;
      color: var(--color-accent-text);
      margin-bottom: var(--space-2, 8px);
      opacity: 0.85;
    }

    .support-ferni-title {
      font-family: var(--font-display);
      font-size: ${t.fs175};
      font-weight: 700;
      color: var(--color-text-primary);
      margin: 0 0 var(--space-2, 8px);
      letter-spacing: -0.01em;
    }

    .support-ferni-subtitle {
      font-size: ${t.fs1};
      color: var(--color-text-secondary);
      margin: 0;
      line-height: 1.65;
    }

    /* Sections */
    .support-ferni-section {
      margin-bottom: var(--space-6, 24px);
    }

    .support-ferni-section-title {
      display: flex;
      align-items: center;
      gap: var(--space-2, 8px);
      font-family: var(--font-display);
      font-size: ${t.fs1};
      font-weight: 600;
      color: var(--color-text-primary);
      margin: 0 0 var(--space-3, 12px);
    }

    .support-ferni-tip-icon {
      width: 20px;
      height: 20px;
      color: var(--persona-text);
    }

    .support-ferni-tip-icon svg {
      width: 100%;
      height: 100%;
    }

    /* Current Tier Badge */
    .support-ferni-current {
      text-align: center;
      padding: var(--space-4, 16px);
      background: var(--color-background-secondary);
      border-radius: var(--radius-xl, 16px);
    }

    .support-ferni-tier-badge {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2, 8px);
      padding: var(--space-2, 8px) var(--space-4, 16px);
      background: var(--color-background-elevated);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-full);
      font-weight: 600;
      color: var(--color-text-primary);
    }

    .support-ferni-tier-badge--active {
      background: linear-gradient(135deg, var(--persona-primary), var(--persona-secondary));
      color: white;
      border-color: transparent;
    }

    .support-ferni-tier-badge svg {
      width: 18px;
      height: 18px;
    }

    .support-ferni-tier-tagline {
      font-size: ${t.fs0875};
      color: var(--color-text-muted);
      margin: var(--space-2, 8px) 0 0;
    }

`;
}

export function getSupportBaseStyles(t: SupportCssTokens): string {
  return part1(t) + part2(t);
}
