/**
 * Support Ferni Tiers, Supporter Status & Cost Breakdown Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module support-ferni/styles-tiers
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { SupportCssTokens } from './types.js';

function part1(t: SupportCssTokens): string {
  return `    /* Upgrade Tier Cards */
    .support-ferni-tiers {
      display: flex;
      flex-direction: column;
      gap: var(--space-3, 12px);
    }

    .support-ferni-tier-card {
      position: relative;
      display: flex;
      flex-direction: column;
      padding: var(--space-4, 16px);
      background: var(--color-background-secondary);
      border: 2px solid transparent;
      border-radius: var(--radius-xl, 16px);
      cursor: pointer;
      text-align: left;
      opacity: 0;
      animation: support-ferni-item-reveal ${t.durTierReveal} ${EASING.GENTLE} forwards;
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
    }

    .support-ferni-tier-card:hover {
      border-color: var(--persona-primary);
      background: var(--color-background-elevated);
      transform: translateY(-2px);
      box-shadow: ${t.tierHoverShadow};
    }

    .support-ferni-tier-card:active {
      transform: scale(0.98) translateY(0);
    }

    .support-ferni-tier-card:focus {
      outline: none;
      box-shadow: ${t.focusRingShadow};
    }

    /* Highlighted tier - subtle emphasis without badge */
    .support-ferni-tier-card--highlighted {
      background: linear-gradient(135deg, var(--persona-tint), ${t.highlightBgEnd});
      border-color: ${t.highlightBorder};
    }

    .support-ferni-tier-card--highlighted:hover {
      border-color: var(--persona-primary);
      background: linear-gradient(135deg, var(--persona-tint), ${t.highlightHoverEnd});
    }

    .support-ferni-tier-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: var(--space-3, 12px);
    }

    .support-ferni-tier-name {
      font-family: var(--font-display);
      font-size: ${t.fs1125};
      font-weight: 600;
      color: var(--color-text-primary);
    }

    .support-ferni-tier-price {
      font-size: ${t.fs1};
      font-weight: 600;
      color: var(--persona-text);
    }

    .${t.tierFeaturesClass} {
      list-style: none;
      padding: 0;
      margin: 0;
      display: flex;
      flex-direction: column;
      gap: var(--space-2, 8px);
    }

    .${t.tierFeaturesClass} li {
      display: flex;
      align-items: center;
      gap: var(--space-2, 8px);
      font-size: ${t.fs0875};
      color: var(--color-text-secondary);
    }

    .${t.tierFeaturesClass} svg {
      width: 16px;
      height: 16px;
      color: var(--persona-text);
      flex-shrink: 0;
    }

`;
}

function part2(t: SupportCssTokens): string {
  return `    /* Manage Section (for subscribers) */
    .support-ferni-manage-status {
      display: flex;
      align-items: center;
      gap: var(--space-4, 16px);
      padding: var(--space-4, 16px);
      background: linear-gradient(135deg, var(--persona-tint), transparent);
      border-radius: var(--radius-xl, 16px);
    }

    .support-ferni-manage-icon {
      width: 48px;
      height: 48px;
      padding: var(--space-3, 12px);
      background: var(--persona-primary);
      border-radius: var(--radius-full);
      color: white;
    }

    .support-ferni-manage-icon svg {
      width: 100%;
      height: 100%;
    }

    .support-ferni-manage-text {
      display: flex;
      flex-direction: column;
    }

    .support-ferni-manage-title {
      font-weight: 600;
      color: var(--color-text-primary);
    }

    .support-ferni-manage-subtitle {
      font-size: ${t.fs0875};
      color: var(--color-text-secondary);
    }

    /* Cost Transparency Section */
    .support-ferni-cost-transparency {
      background: var(--color-background-secondary);
      border-radius: var(--radius-xl, 16px);
      padding: var(--space-4, 16px);
    }

    .support-ferni-cost-transparency .support-ferni-section-title {
      margin-bottom: var(--space-3, 12px);
    }

    .support-ferni-cost-transparency .support-ferni-section-title svg {
      width: 20px;
      height: 20px;
      color: var(--persona-text);
    }

    .support-ferni-cost-intro {
      font-size: ${t.fs0875};
      color: var(--color-text-secondary);
      line-height: 1.5;
      margin: 0 0 var(--space-3, 12px);
    }

    .support-ferni-cost-items {
      display: flex;
      flex-direction: column;
      gap: var(--space-2, 8px);
      margin-bottom: var(--space-3, 12px);
    }

    .support-ferni-cost-item {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: var(--space-2, 8px) var(--space-3, 12px);
      background: var(--color-background-elevated);
      border-radius: var(--radius-md, 8px);
      opacity: 0;
      animation: support-ferni-item-reveal ${t.durCostReveal} ${EASING.GENTLE} forwards;
    }

    .support-ferni-cost-label {
      font-size: ${t.fs09};
      color: var(--color-text-secondary);
    }

    .support-ferni-cost-value {
      font-family: var(--font-mono, monospace);
      font-size: ${t.fs09};
      font-weight: 600;
      color: var(--color-text-primary);
    }

    .support-ferni-cost-total {
      background: linear-gradient(135deg, var(--persona-tint), ${t.costTotalEnd});
      margin-top: var(--space-2, 8px);
    }

    .support-ferni-cost-total .support-ferni-cost-label {
      font-weight: 600;
      color: var(--color-text-primary);
    }

    .support-ferni-cost-total .support-ferni-cost-value {
      color: var(--color-accent-text);
      font-size: ${t.fs1};
      font-weight: 700;
    }

    .support-ferni-cost-note {
      font-size: ${t.fs08125};
      color: var(--color-text-muted);
      line-height: 1.6;
      margin: var(--space-3, 12px) 0 0;
    }

`;
}

export function getSupportTiersStyles(t: SupportCssTokens): string {
  return part1(t) + part2(t);
}
