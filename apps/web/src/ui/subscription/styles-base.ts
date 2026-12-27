/**
 * Subscription UI Base, Modal & Header Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module subscription/styles-base
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { SubscriptionCssTokens } from './types.js';

function part1(t: SubscriptionCssTokens): string {
  return `
    /* Screen reader only utility */
    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }
    
    /* Subscription Modal */
    .subscription-modal {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: var(--space-4, 16px);
      opacity: 0;
      pointer-events: none;
      transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD};
    }
    
    @media (prefers-reduced-motion: reduce) {
      .subscription-modal {
        transition: opacity ${t.d0};
      }
    }
    
    .subscription-modal--visible {
      opacity: 1;
      pointer-events: auto;
    }
    
    .subscription-backdrop {
      position: absolute;
      inset: 0;
      background: ${t.c1};
    }

    .subscription-card {
      position: relative;
      background: ${t.c2};
      border: 1px solid ${t.c3};
      border-radius: var(--radius-xl, 20px);
      box-shadow: ${t.sh1};
      max-width: min(900px, 100%);
      width: 100%;
      max-height: 90vh;
      overflow-y: auto;
      padding: var(--space-8, 32px);
    }
    
    .subscription-card--limit {
      max-width: clamp(336px, 90vw, 480px);
      text-align: center;
    }
    
    /* Close Button - High visibility focus state */
    .subscription-close {
      position: absolute;
      top: var(--space-4, 16px);
      right: var(--space-4, 16px);
      width: 44px;
      height: 44px;
      min-width: 44px;
      min-height: 44px;
      border: 2px solid transparent;
      background: ${t.c4};
      border-radius: var(--radius-full, 9999px);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: ${t.c5};
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
    }
    
    .subscription-close:hover {
      background: ${t.c6};
      color: ${t.c7};
    }
    
    .subscription-close:focus {
      outline: none;
      border-color: ${t.c8};
      box-shadow: ${t.sh2};
    }
    
    .subscription-close:focus:not(:focus-visible) {
      border-color: transparent;
      box-shadow: none;
    }
    
    .subscription-close svg {
      width: 20px;
      height: 20px;
    }
    
    .subscription-header {
      text-align: center;
      margin-bottom: var(--space-8, 32px);
    }
    `;
}

function part2(t: SubscriptionCssTokens): string {
  return `    .subscription-eyebrow {
      display: inline-block;
      font-size: ${t.fs1};
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--color-accent-text);
      margin-bottom: var(--space-2, 8px);
    }
    
    .subscription-title {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: ${t.fs7};
      font-weight: 700;
      color: ${t.c7};
      margin: 0 0 var(--space-2, 8px);
    }
    
    .subscription-subtitle {
      font-size: ${t.fs4};
      color: ${t.c5};
      margin: 0;
      max-width: clamp(350px, 90vw, 500px);
      margin-inline: auto;
      line-height: 1.5;
    }
    
    .limit-icon {
      width: 64px;
      height: 64px;
      margin: 0 auto var(--space-4, 16px);
      padding: var(--space-4, 16px);
      background: ${t.c9};
      border-radius: var(--radius-full, 9999px);
      color: var(--color-accent-text);
    }
    
    .limit-icon svg {
      width: 100%;
      height: 100%;
    }
    
    .reset-date {
      font-size: ${t.fs2};
      color: ${t.c10};
      margin-top: var(--space-2, 8px);
    }
    
    /* Tier Cards */
    .subscription-tiers {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
      gap: var(--space-4, 16px);
      margin-bottom: var(--space-6, 24px);
    }
    
    .tier-card {
      position: relative;
      background: ${t.c11};
      border: 2px solid transparent;
      border-radius: var(--radius-xl, 16px);
      padding: var(--space-6, 24px);
      opacity: 0;
      transition: all ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }
    
    @media (prefers-reduced-motion: reduce) {
      .tier-card {
        opacity: 1;
        transition: border-color ${DURATION.FAST}ms;
      }
    }
    
    .tier-card:hover {
      border-color: ${t.c12};
    }
    
    .tier-card--popular {
      border-color: ${t.c8};
      background: linear-gradient(135deg, 
        ${t.c13} 0%,
        ${t.c11} 100%
      );
    }
    
    .tier-card--current {
      border-color: ${t.c8};
    }
    
    .tier-badge {
      position: absolute;
      top: -10px;
      left: 50%;
      transform: translateX(-50%);
      padding: var(--space-1, 4px) var(--space-3, 12px);
      background: ${t.c8};
      color: white;
      font-size: ${t.fs1};
      font-weight: 600;
      border-radius: var(--radius-full, 9999px);
      display: flex;
      align-items: center;
      gap: var(--space-1, 4px);
      white-space: nowrap;
    }
    
    .tier-badge svg {
      width: 12px;
      height: 12px;
    }
    
    .tier-badge--current {
      background: ${t.c5};
    }`;
}

export function getSubscriptionBaseStyles(t: SubscriptionCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
