/**
 * Queue items, reviews, stats grid, and responsive styles for Marketplace Admin UI.
 *
 * @module ui/marketplace-admin/styles-content
 */

import { DURATION } from '../../config/animation-constants.js';
import type { MarketplaceAdminCssTokens } from './types.js';

export function getMarketplaceAdminContentStyles(tokens: MarketplaceAdminCssTokens): string {
  return getQueueItemStyles(tokens) + getReviewStatsResponsiveStyles(tokens);
}

function getQueueItemStyles(tokens: MarketplaceAdminCssTokens): string {
  return `

    .queue-list, .reviews-list {
      display: flex;
      flex-direction: column;
      gap: var(--space-4, 16px);
    }

    .queue-item, .review-item {
      background: var(--color-background-secondary);
      border-radius: var(--radius-xl);
      padding: var(--space-5, 20px);
    }

    .queue-item-header {
      display: flex;
      align-items: flex-start;
      gap: var(--space-4, 16px);
      margin-bottom: var(--space-3, 12px);
    }

    .item-icon {
      width: 48px;
      height: 48px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--persona-tint);
      border-radius: var(--radius-lg);
      color: var(--persona-text);
    }

    .item-icon.agent {
      background: color-mix(in srgb, var(--color-semantic-info) 15%, transparent);
      color: var(--color-semantic-info);
    }

    .item-icon svg {
      width: 24px;
      height: 24px;
    }

    .item-info {
      flex: 1;
    }

    .item-name {
      font-weight: 600;
      color: var(--color-text-primary);
      margin: 0;
    }

    .item-meta {
      font-size: ${tokens.fs0875};
      color: var(--color-text-secondary);
      margin: var(--space-1, 4px) 0 0;
    }

    .verified-badge {
      color: var(--color-semantic-success);
      margin-left: var(--space-1, 4px);
    }

    .item-trust {
      display: flex;
      align-items: center;
      gap: var(--space-1, 4px);
      font-size: ${tokens.fs075};
      font-weight: 500;
      padding: var(--space-1, 4px) var(--space-2, 8px);
      border-radius: var(--radius-full);
      text-transform: capitalize;
    }

    .item-trust svg {
      width: 14px;
      height: 14px;
    }

    .item-trust[data-trust="verified"] {
      background: var(--color-semantic-success-glow);
      color: var(--color-semantic-success);
    }

    .item-trust[data-trust="community"] {
      background: var(--color-semantic-warning-glow);
      color: var(--color-semantic-warning);
    }

    .item-trust[data-trust="unverified"] {
      background: var(--color-semantic-error-glow);
      color: var(--color-semantic-error);
    }

    .item-description {
      font-size: ${tokens.fs09375};
      color: var(--color-text-secondary);
      line-height: 1.5;
      margin: 0 0 var(--space-3, 12px);
    }

    .item-details {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-4, 16px);
      font-size: ${tokens.fs08125};
      color: var(--color-text-muted);
      margin-bottom: var(--space-3, 12px);
    }

    .item-details .detail.time {
      margin-left: auto;
    }

    .item-tags {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2, 8px);
      margin-bottom: var(--space-4, 16px);
    }

    .tag {
      font-size: ${tokens.fs075};
      padding: var(--space-1, 4px) var(--space-2, 8px);
      background: var(--tonal-surface-2);
      color: var(--color-text-secondary);
      border-radius: var(--radius-full);
      transition: ${tokens.tagBgTransition};
    }

    .tag:hover {
      background: var(--tonal-surface-3);
    }`;
}

function getReviewStatsResponsiveStyles(tokens: MarketplaceAdminCssTokens): string {
  return `

    .item-actions, .review-actions {
      display: flex;
      justify-content: flex-end;
      gap: var(--space-3, 12px);
    }

    .action-btn {
      display: flex;
      align-items: center;
      gap: var(--space-2, 8px);
      padding: var(--space-2, 8px) var(--space-4, 16px);
      border-radius: var(--radius-lg);
      font-size: ${tokens.fs0875};
      font-weight: 600;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .action-btn svg {
      width: 16px;
      height: 16px;
    }

    .action-btn--approve {
      background: var(--color-semantic-success);
      color: white;
      border: none;
    }

    .action-btn--approve:hover {
      filter: brightness(1.1);
    }

    .action-btn--reject {
      background: transparent;
      color: var(--color-semantic-error);
      border: 2px solid var(--color-semantic-error);
    }

    .action-btn--reject:hover {
      background: var(--color-semantic-error-glow);
    }

    .review-header {
      display: flex;
      align-items: center;
      gap: var(--space-3, 12px);
      margin-bottom: var(--space-2, 8px);
    }

    .review-rating {
      color: var(--color-semantic-warning);
    }

    .review-author {
      font-weight: 500;
      color: var(--color-text-primary);
    }

    .review-time {
      font-size: ${tokens.fs075};
      color: var(--color-text-muted);
      margin-left: auto;
    }

    .review-title {
      font-weight: 600;
      color: var(--color-text-primary);
      margin: 0 0 var(--space-2, 8px);
    }

    .review-body {
      font-size: ${tokens.fs09375};
      color: var(--color-text-secondary);
      line-height: 1.5;
      margin: 0 0 var(--space-4, 16px);
    }

    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: var(--space-4, 16px);
    }

    .stat-card {
      background: var(--color-background-secondary);
      border-radius: var(--radius-xl);
      padding: var(--space-6, 24px);
      text-align: center;
    }

    .stat-value {
      font-family: var(--font-display);
      font-size: ${tokens.fs250};
      font-weight: 700;
      color: var(--color-text-primary);
    }

    .stat-label {
      font-size: ${tokens.fs0875};
      color: var(--color-text-secondary);
      margin-top: var(--space-1, 4px);
    }

    @media (max-width: 768px) {
      .admin-panel {
        margin: 0;
        border-radius: 0;
        max-height: 100vh;
      }

      .queue-item-header {
        flex-wrap: wrap;
      }

      .item-trust {
        order: 3;
        width: 100%;
        justify-content: center;
        margin-top: var(--space-2, 8px);
      }
    }
  `;
}
