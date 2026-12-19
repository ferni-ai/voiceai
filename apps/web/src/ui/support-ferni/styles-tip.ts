/**
 * Support Ferni Tip, Billing & Vision Journey Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module support-ferni/styles-tip
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { SupportCssTokens } from './types.js';

function part1(t: SupportCssTokens): string {
  return `    /* Tip Section */
    .support-ferni-tip-desc {
      font-size: ${t.fs0875};
      color: var(--color-text-secondary);
      margin: 0 0 var(--space-4, 16px);
      line-height: 1.5;
    }

    .support-ferni-tip-amounts {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: var(--space-2, 8px);
      margin-bottom: var(--space-3, 12px);
    }

    .support-ferni-tip-btn {
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: var(--space-3, 12px);
      background: var(--color-background-secondary);
      border: 2px solid transparent;
      border-radius: var(--radius-lg, 12px);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms ${EASING.SPRING};
    }

    .support-ferni-tip-btn:hover {
      background: var(--color-background-elevated);
      border-color: var(--persona-primary);
      transform: translateY(-2px);
    }

    .support-ferni-tip-btn:active {
      transform: scale(0.96) translateY(0);
    }

    .support-ferni-tip-btn:focus {
      outline: none;
      box-shadow: ${t.focusRingShadow};
    }

    .support-ferni-tip-btn--selected {
      background: var(--persona-tint);
      border-color: var(--persona-primary);
    }

    .support-ferni-tip-label {
      font-size: ${t.fs125};
      font-weight: 600;
      color: var(--color-text-primary);
    }

    .support-ferni-tip-impact {
      font-size: ${t.fs075};
      color: var(--color-text-muted);
      margin-top: var(--space-1, 4px);
    }

    .support-ferni-tip-custom-wrap {
      display: flex;
      align-items: center;
      gap: var(--space-2, 8px);
      padding: var(--space-3, 12px) var(--space-4, 16px);
      background: var(--color-background-secondary);
      border-radius: var(--radius-lg, 12px);
      margin-bottom: var(--space-4, 16px);
    }

    .support-ferni-tip-custom-prefix {
      font-size: ${t.fs1};
      font-weight: 500;
      color: var(--color-text-muted);
    }

    .support-ferni-tip-custom {
      flex: 1;
      border: none;
      background: transparent;
      font-size: ${t.fs1};
      color: var(--color-text-primary);
      outline: none;
    }

    .support-ferni-tip-custom::placeholder {
      color: var(--color-text-muted);
    }

    .support-ferni-plant-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2, 8px);
      width: 100%;
      padding: var(--space-4, 16px);
      background: var(--persona-primary);
      color: white;
      border: none;
      border-radius: var(--radius-full, 100px);
      font-size: ${t.fs1};
      font-weight: 600;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms ${EASING.SPRING};
    }

    .support-ferni-plant-btn:hover:not(:disabled) {
      background: var(--persona-secondary);
      transform: translateY(-2px);
      box-shadow: ${t.plantHoverShadow};
    }

    .support-ferni-plant-btn:active:not(:disabled) {
      transform: scale(0.97) translateY(0);
      box-shadow: ${t.plantActiveShadow};
    }

    .support-ferni-plant-btn:focus {
      outline: none;
      box-shadow: ${t.focusRingShadow};
    }

    .support-ferni-plant-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .support-ferni-plant-btn svg {
      width: 20px;
      height: 20px;
      transition: transform ${DURATION.FAST}ms ${EASING.SPRING};
    }

    .support-ferni-plant-btn:hover:not(:disabled) svg {
      transform: rotate(-10deg) scale(1.1);
    }

`;
}

function part2(t: SupportCssTokens): string {
  return `    /* Billing Link */
    .support-ferni-billing-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2, 8px);
      width: 100%;
      padding: var(--space-3, 12px);
      background: transparent;
      color: var(--color-text-secondary);
      border: 1px solid var(--color-border);
      border-radius: var(--radius-lg, 12px);
      font-size: ${t.fs0875};
      font-weight: 500;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
    }

    .support-ferni-billing-btn:hover {
      background: var(--color-background-secondary);
      color: var(--color-text-primary);
      border-color: var(--color-border-strong);
    }

    .support-ferni-billing-btn:focus {
      outline: none;
      box-shadow: ${t.focusRingShadow};
    }

    .support-ferni-billing-btn svg {
      width: 16px;
      height: 16px;
    }

    .support-ferni-billing-btn svg:last-child {
      width: 14px;
      height: 14px;
      opacity: 0.6;
    }

    /* Vision Journey Button */
    .support-ferni-journey-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2, 8px);
      width: 100%;
      padding: var(--space-4, 16px);
      margin-bottom: var(--space-6, 24px);
      background: linear-gradient(135deg, ${t.journeyBgStart}, transparent);
      border: 1.5px solid ${t.journeyBorder};
      border-radius: var(--radius-xl, 16px);
      font-size: ${t.fs09375};
      font-weight: 500;
      color: var(--color-accent-text);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms ${EASING.SPRING};
    }

    .support-ferni-journey-btn:hover {
      background: var(--persona-tint);
      border-color: var(--persona-primary);
      transform: translateY(-2px);
      box-shadow: ${t.journeyHoverShadow};
    }

    .support-ferni-journey-btn:active {
      transform: scale(0.98) translateY(0);
    }

    .support-ferni-journey-btn:focus {
      outline: none;
      box-shadow: ${t.focusRingShadow};
    }

    .support-ferni-journey-btn svg {
      width: 20px;
      height: 20px;
      transition: transform ${DURATION.FAST}ms ${EASING.SPRING};
    }

    .support-ferni-journey-btn:hover svg:last-child {
      transform: translateX(3px);
    }

    .support-ferni-journey-btn svg:last-child {
      width: 16px;
      height: 16px;
      opacity: 0.7;
    }

`;
}

export function getSupportTipStyles(t: SupportCssTokens): string {
  return part1(t) + part2(t);
}
