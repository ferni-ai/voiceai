/**
 * Subscription UI Tier Cards, Limit & Celebration Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module subscription/styles-tiers
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { TIER_FEATURES_CLASS } from './a11y.js';
import type { SubscriptionCssTokens } from './types.js';

function part1(t: SubscriptionCssTokens): string {
  return `    
    .tier-name {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: ${t.fs5};
      font-weight: 700;
      color: ${t.c7};
      margin: 0 0 var(--space-1, 4px);
    }
    
    .tier-description {
      font-size: ${t.fs2};
      color: ${t.c5};
      margin: 0 0 var(--space-4, 16px);
    }
    
    .tier-price {
      margin-bottom: var(--space-4, 16px);
    }
    
    .tier-amount {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: ${t.fs7};
      font-weight: 700;
      color: ${t.c7};
    }
    
    .tier-period {
      font-size: ${t.fs2};
      color: ${t.c10};
    }
    
    .${TIER_FEATURES_CLASS} {
      list-style: none;
      padding: 0;
      margin: 0 0 var(--space-6, 24px);
    }
    
    .${TIER_FEATURES_CLASS} li {
      display: flex;
      align-items: center;
      gap: var(--space-2, 8px);
      font-size: ${t.fs2};
      color: ${t.c5};
      padding: var(--space-2, 8px) 0;
      border-bottom: 1px solid ${t.c14};
    }
    
    .${TIER_FEATURES_CLASS} li:last-child {
      border-bottom: none;
    }
    
    .${TIER_FEATURES_CLASS} svg {
      width: 16px;
      height: 16px;
      min-width: 16px;
      color: var(--color-accent-text);
      flex-shrink: 0;
    }
    
    /* Tier Button - WCAG AA Focus State */
    .tier-button {
      width: 100%;
      min-height: 44px;
      padding: var(--space-3, 12px) var(--space-4, 16px);
      border: 2px solid ${t.c8};
      background: transparent;
      color: var(--color-accent-text);
      font-size: ${t.fs3};
      font-weight: 600;
      border-radius: var(--radius-lg, 12px);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2, 8px);
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
    }
    
    .tier-button:hover:not(:disabled) {
      background: ${t.c8};
      color: white;
    }
    
    .tier-button:focus {
      outline: none;
      box-shadow: ${t.sh3};
    }
    
    .tier-button:focus:not(:focus-visible) {
      box-shadow: none;
    }
    
    .tier-button:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }
    
    .tier-button--loading {
      pointer-events: none;
    }
    
    .tier-card--popular .tier-button {
      background: ${t.c8};
      color: white;
    }
    
    .tier-card--popular .tier-button:hover:not(:disabled) {
      background: ${t.c15};
    }
    
    /* Spinner Animation */
    .subscription-spinner {
      width: 20px;
      height: 20px;
      animation: subscription-spin ${t.d1} linear infinite;
    }
    
    @keyframes subscription-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }`;
}

function part2(t: SubscriptionCssTokens): string {
  return `    
    @media (prefers-reduced-motion: reduce) {
      .subscription-spinner {
        animation: none;
      }
    }
    
    /* Limit Actions */
    .limit-actions {
      display: flex;
      flex-direction: column;
      gap: var(--space-3, 12px);
      margin: var(--space-6, 24px) 0;
    }
    
    .limit-button {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2, 8px);
      min-height: 48px;
      padding: var(--space-4, 16px);
      border-radius: var(--radius-lg, 12px);
      font-size: ${t.fs3};
      font-weight: 600;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
    }
    
    .limit-button svg {
      width: 20px;
      height: 20px;
    }
    
    .limit-button--primary {
      background: ${t.c8};
      color: white;
      border: none;
    }
    
    .limit-button--primary:hover {
      background: ${t.c15};
    }
    
    .limit-button--primary:focus {
      outline: none;
      box-shadow: ${t.sh3};
    }
    
    .limit-button--secondary {
      background: transparent;
      color: ${t.c5};
      border: 2px solid ${t.c16};
    }
    
    .limit-button--secondary:hover {
      background: ${t.c11};
      border-color: ${t.c5};
    }
    
    .limit-button--secondary:focus {
      outline: none;
      box-shadow: ${t.sh4};
    }
    
    .subscription-footer {
      text-align: center;
      font-size: ${t.fs2};
      color: ${t.c10};
      margin: 0;
    }
    
    /* Celebration Modal */
    .celebration-card {
      max-width: clamp(294px, 90vw, 420px);
      text-align: center;
      padding: var(--space-10, 40px);
    }
    
    .celebration-content {
      display: flex;
      flex-direction: column;
      align-items: center;
    }
    
    .celebration-icon {
      width: 80px;
      height: 80px;
      padding: var(--space-5, 20px);
      background: linear-gradient(135deg, 
        ${t.c17} 0%,
        ${t.c13} 100%
      );
      border-radius: var(--radius-full, 9999px);
      color: var(--color-accent-text);
      margin-bottom: var(--space-4, 16px);
      animation: celebration-pulse ${t.d2} ease-in-out infinite;
    }
    
    @media (prefers-reduced-motion: reduce) {
      .celebration-icon {
        animation: none;
      }
    }
    
    .celebration-icon svg {
      width: 100%;
      height: 100%;
    }
    
    .celebration-message {
      font-size: ${t.fs4};
      color: ${t.c5};
      line-height: 1.6;
      margin: 0 0 var(--space-6, 24px);
    }
    
    .celebration-tier {
      margin-bottom: var(--space-6, 24px);
    }
    `;
}

export function getSubscriptionTierStyles(t: SubscriptionCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
