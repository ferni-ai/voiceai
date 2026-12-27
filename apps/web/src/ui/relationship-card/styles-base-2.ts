import { DURATION } from '../../config/animation-constants.js';

export const REL_CARD_BASE_STYLES_2 = `
    .rc-quick-action svg {
      width: 14px;
      height: 14px;
    }

    /* =========================================================================
       FERNI NOTICES
       ========================================================================= */

    .rc-notices {
      padding: var(--space-4, 1rem) var(--space-6, 1.5rem);
      background: var(--persona-tint);
      border-bottom: 1px solid var(--color-border);
    }

    .rc-notices-header {
      display: flex;
      align-items: center;
      gap: var(--space-2, 0.5rem);
      margin-bottom: var(--space-3, 0.75rem);
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: var(--color-accent-text);
    }

    .rc-notices-header svg {
      width: 14px;
      height: 14px;
    }

    .rc-notice {
      display: flex;
      align-items: flex-start;
      gap: var(--space-3, 0.75rem);
      padding: var(--space-2-5, 0.625rem) 0;
    }

    .rc-notice + .rc-notice {
      border-top: 1px solid var(--color-border);
    }

    .rc-notice-icon {
      width: 20px;
      height: 20px;
      color: var(--color-accent-text);
      flex-shrink: 0;
      margin-top: 1px;
    }

    .rc-notice-content {
      flex: 1;
      font-size: var(--text-sm, 0.875rem);
      color: var(--color-text-secondary);
      line-height: 1.5;
    }

    .rc-notice-action {
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      color: var(--color-accent-text);
      background: none;
      border: none;
      padding: 0;
      cursor: pointer;
      text-decoration: underline;
      text-underline-offset: 2px;
    }

    .rc-notice-action:hover {
      color: var(--persona-secondary);
    }

    /* =========================================================================
       TABS
       ========================================================================= */

    .rc-tabs {
      display: flex;
      gap: var(--space-1, 0.25rem);
      padding: var(--space-3, 0.75rem) var(--space-6, 1.5rem);
      border-bottom: 1px solid var(--color-border);
      background: var(--color-background-elevated);
    }

    .rc-tab {
      padding: var(--space-2, 0.5rem) var(--space-4, 1rem);
      border: none;
      background: transparent;
      border-radius: var(--radius-lg, 1rem);
      font-size: var(--text-sm, 0.875rem);
      font-weight: 500;
      color: var(--color-text-muted);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
      display: flex;
      align-items: center;
      gap: var(--space-1-5, 0.375rem);
    }

    .rc-tab svg {
      width: 16px;
      height: 16px;
    }

    .rc-tab:hover {
      background: var(--color-bg-tertiary);
      color: var(--color-text-secondary);
    }

    .rc-tab.active {
      background: var(--persona-primary);
      color: white;
    }

    .rc-tab:focus-visible {
      outline: 2px solid var(--persona-primary);
      outline-offset: 2px;
    }
  `;
