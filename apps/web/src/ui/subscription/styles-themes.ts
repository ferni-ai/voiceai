/**
 * Subscription UI Usage Indicator, Dark Theme & Responsive Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module subscription/styles-themes
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import { TIER_FEATURES_CLASS } from './a11y.js';
import type { SubscriptionCssTokens } from './types.js';

function part1(t: SubscriptionCssTokens): string {
  return `    .celebration-tier .tier-badge {
      position: relative;
      top: auto;
      left: auto;
      transform: none;
      display: inline-flex;
      background: ${t.c8};
      color: white;
      padding: var(--space-2, 8px) var(--space-4, 16px);
      border-radius: var(--radius-full, 9999px);
      font-size: ${t.fs2};
      font-weight: 600;
    }
    
    .celebration-button {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2, 8px);
      min-height: 48px;
      padding: var(--space-4, 16px) var(--space-8, 32px);
      background: ${t.c8};
      color: white;
      border: none;
      border-radius: var(--radius-lg, 12px);
      font-size: ${t.fs3};
      font-weight: 600;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
    }
    
    .celebration-button:hover {
      background: ${t.c15};
      transform: translateY(-2px);
    }
    
    .celebration-button:focus {
      outline: none;
      box-shadow: ${t.sh3};
    }
    
    @media (prefers-reduced-motion: reduce) {
      .celebration-button:hover {
        transform: none;
      }
    }
    
    .celebration-button svg {
      width: 20px;
      height: 20px;
    }
    
    @keyframes celebration-pulse {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.05); }
    }
    
    /* Usage Indicator */
    .usage-indicator {
      position: fixed;
      bottom: 100px;
      left: 50%;
      transform: translateX(-50%);
      background: ${t.c18};
      border-radius: var(--radius-full, 9999px);
      padding: var(--space-3, 12px) var(--space-5, 20px);
      box-shadow: ${t.sh5};
      cursor: pointer;
      transition: all ${DURATION.NORMAL}ms ${EASING.STANDARD};
      z-index: var(--z-toast);
    }
    
    .usage-indicator:hover {
      transform: translateX(-50%) translateY(-2px);
      box-shadow: ${t.sh6};
    }
    
    .usage-indicator--hidden {
      opacity: 0;
      transform: translateX(-50%) translateY(10px);
      pointer-events: none;
    }
    
    .usage-indicator__content {
      display: flex;
      align-items: center;
      gap: var(--space-3, 12px);
    }
    
    .usage-indicator__text {
      font-size: ${t.fs2};
      font-weight: 500;
      color: ${t.c7};
      white-space: nowrap;
    }
    
    .usage-indicator__bar {
      width: 60px;
      height: 6px;
      background: ${t.c19};
      border-radius: var(--radius-full, 9999px);
      overflow: hidden;
    }
    
    .usage-indicator__fill {
      height: 100%;
      background: ${t.c8};
      border-radius: var(--radius-full, 9999px);
      transition: width ${DURATION.SLOW}ms ${EASING.STANDARD};
    }
    `;
}

function part2(t: SubscriptionCssTokens): string {
  return `    /* Dark Theme */
    @media (prefers-color-scheme: dark) {
      .subscription-backdrop {
        background: ${t.c20};
      }
      
      .subscription-card {
        background: ${t.c21};
      }
      
      .tier-card {
        background: ${t.c22};
      }
      
      .${TIER_FEATURES_CLASS} li {
        border-color: ${t.c23};
      }
      
      .subscription-title,
      .tier-name,
      .tier-amount {
        color: ${t.c24};
      }
      
      .subscription-subtitle,
      .tier-description,
      .${TIER_FEATURES_CLASS} li,
      .celebration-message {
        color: ${t.c25};
      }
      
      .subscription-eyebrow {
        color: var(--color-accent-text);
      }
      
      .subscription-close {
        background: ${t.c22};
        color: ${t.c25};
      }
      
      .subscription-close:hover {
        background: ${t.c26};
      }
      
      .usage-indicator {
        background: ${t.c21};
      }
      
      .usage-indicator__text {
        color: ${t.c24};
      }
      
      .usage-indicator__bar {
        background: ${t.c26};
      }
    }
    
    /* Responsive */
    @media (max-width: 768px) {
      .subscription-modal {
        /* Safe area padding for notched devices */
        padding: max(var(--space-4, 16px), env(safe-area-inset-top, 0))
                 max(var(--space-4, 16px), env(safe-area-inset-right, 0))
                 max(var(--space-4, 16px), env(safe-area-inset-bottom, 0))
                 max(var(--space-4, 16px), env(safe-area-inset-left, 0));
      }
      
      .subscription-card {
        padding: var(--space-5, 20px);
        /* Account for safe areas in max height */
        max-height: calc(100vh - env(safe-area-inset-top, 0) - env(safe-area-inset-bottom, 0) - 32px);
        max-height: calc(100dvh - env(safe-area-inset-top, 0) - env(safe-area-inset-bottom, 0) - 32px);
        /* iOS smooth scrolling */
        -webkit-overflow-scrolling: touch;
        overscroll-behavior: contain;
      }
      
      .subscription-tiers {
        grid-template-columns: 1fr;
      }
      
      .subscription-title {
        font-size: ${t.fs6};
      }
      
      .tier-amount {
        font-size: ${t.fs6};
      }
      
      .celebration-card {
        padding: var(--space-6, 24px);
      }
    }
    
    /* iOS Safari specific fixes */
    @supports (-webkit-touch-callout: none) {
      @media (max-width: 768px) {
        .subscription-card {
          max-height: -webkit-fill-available;
        }
      }
    }
    
    /* High Contrast Mode */
    @media (prefers-contrast: high) {
      .tier-card {
        border-width: 3px;
      }
      
      .tier-button {
        border-width: 3px;
      }
      
      .subscription-close:focus,
      .tier-button:focus,
      .limit-button:focus,
      .celebration-button:focus {
        box-shadow: ${t.sh7};
      }
    }
  `;
}

export function getSubscriptionThemeStyles(t: SubscriptionCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
