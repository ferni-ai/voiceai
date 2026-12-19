/**
 * Shell, header, tabs, and empty-state styles for Marketplace Admin Review Queue UI.
 *
 * @module ui/marketplace-admin/styles-shell
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { MarketplaceAdminCssTokens } from './types.js';

export function getMarketplaceAdminShellStyles(tokens: MarketplaceAdminCssTokens): string {
  return getAdminFrameStyles(tokens) + getAdminTabsEmptyStyles(tokens);
}

function getAdminFrameStyles(tokens: MarketplaceAdminCssTokens): string {
  return `
    .marketplace-admin-panel {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      opacity: 0;
      pointer-events: none;
      transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD};
    }

    .marketplace-admin-panel.visible {
      opacity: 1;
      pointer-events: auto;
    }

    .admin-backdrop {
      position: absolute;
      inset: 0;
      background: ${tokens.backdropBg};
    }

    .admin-panel {
      position: relative;
      width: 100%;
      max-width: min(900px, 100%);
      margin: var(--space-8, 32px) auto;
      background: var(--color-background-elevated);
      border-radius: var(--radius-2xl);
      box-shadow: var(--shadow-2xl);
      display: flex;
      flex-direction: column;
      max-height: calc(100vh - 64px);
      overflow: hidden;
    }

    .admin-header {
      padding: var(--space-6, 24px);
      border-bottom: 1px solid var(--color-border-subtle);
    }

    .admin-close {
      position: absolute;
      top: var(--space-4, 16px);
      right: var(--space-4, 16px);
      width: 36px;
      height: 36px;
      border: none;
      background: var(--color-background-secondary);
      border-radius: var(--radius-full);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-text-secondary);
      transition: all ${DURATION.FAST}ms;
    }

    .admin-close:hover {
      background: var(--color-background-tertiary);
      color: var(--color-text-primary);
    }

    .admin-close svg {
      width: 18px;
      height: 18px;
    }

    .admin-title {
      font-family: var(--font-display);
      font-size: ${tokens.fs150};
      font-weight: 700;
      color: var(--color-text-primary);
      margin: 0;
    }

    .admin-subtitle {
      font-size: ${tokens.fs0875};
      color: var(--color-text-secondary);
      margin: var(--space-1, 4px) 0 0;
    }`;
}

function getAdminTabsEmptyStyles(tokens: MarketplaceAdminCssTokens): string {
  return `

    .admin-tabs {
      display: flex;
      gap: var(--space-1, 4px);
      padding: var(--space-2, 8px) var(--space-6, 24px);
      background: var(--color-background-secondary);
      border-bottom: 1px solid var(--color-border-subtle);
    }

    .admin-tab {
      display: flex;
      align-items: center;
      gap: var(--space-2, 8px);
      padding: var(--space-2, 8px) var(--space-4, 16px);
      border: none;
      background: transparent;
      border-radius: var(--radius-md);
      font-size: ${tokens.fs0875};
      font-weight: 500;
      color: var(--color-text-secondary);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .admin-tab:hover {
      background: var(--color-background-tertiary);
      color: var(--color-text-primary);
    }

    .admin-tab--active {
      background: var(--persona-tint);
      color: var(--persona-text);
    }

    .admin-tab svg {
      width: 16px;
      height: 16px;
    }

    .tab-badge {
      font-size: ${tokens.fs075};
      padding: 2px 6px;
      background: var(--color-background-tertiary);
      border-radius: var(--radius-full);
    }

    .admin-tab--active .tab-badge {
      background: var(--persona-primary);
      color: white;
    }

    .admin-content {
      flex: 1;
      overflow-y: auto;
      padding: var(--space-6, 24px);
    }

    .admin-empty {
      text-align: center;
      padding: var(--space-12, 48px);
    }

    .empty-icon {
      width: 64px;
      height: 64px;
      margin: 0 auto var(--space-4, 16px);
      display: flex;
      align-items: center;
      justify-content: center;
      background: var(--color-semantic-success-glow);
      border-radius: var(--radius-full);
      color: var(--color-semantic-success);
    }

    .empty-icon svg {
      width: 32px;
      height: 32px;
    }

    .admin-empty h3 {
      font-family: var(--font-display);
      font-size: ${tokens.fs125};
      color: var(--color-text-primary);
      margin: 0;
    }

    .admin-empty p {
      color: var(--color-text-secondary);
      margin: var(--space-2, 8px) 0 0;
    }`;
}
