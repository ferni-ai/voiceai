/**
 * Overlay, panel, header, search, and filter styles for Your People UI.
 *
 * @module ui/your-people/styles-layout
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { YourPeopleCssTokens, YourPeopleFixedRules } from './types.js';

function getOverlayAndHeaderStyles(
  t: YourPeopleCssTokens,
  rules: YourPeopleFixedRules
): string {
  return `
    /* =========================================================================
       YOUR PEOPLE - Relationship Hub
       ========================================================================= */
    
    .your-people-overlay {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      pointer-events: none;
      transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }

    .your-people-overlay.open {
      opacity: 1;
      pointer-events: auto;
    }

    .your-people-backdrop {
      position: absolute;
      inset: 0;
      background: ${t.cBackdrop};
    }

    .your-people-panel {
      position: relative;
      width: 94%;
      max-width: clamp(392px, 90vw, 560px);
      max-height: 85vh;
      background: var(--color-bg-elevated, ${t.cBgElevated});
      border: 1px solid var(--color-border-subtle, ${t.cBorderSubtle});
      border-radius: var(--radius-xl, 20px);
      box-shadow: ${t.sPanel};
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transform: scale(0.96) translateY(8px);
      transition: transform ${DURATION.NORMAL}ms ${EASING.SPRING};
    }

    .your-people-overlay.open .your-people-panel {
      transform: scale(1) translateY(0);
    }

    /* =========================================================================
       HEADER
       ========================================================================= */
    
    .yp-header {
      padding: var(--space-5, 1.25rem) var(--space-6, 1.5rem);
      border-bottom: 1px solid var(--color-border, ${t.cBorderSubtle});
    }

    .yp-header-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      margin-bottom: var(--space-4, 1rem);
    }

${rules.eyebrow}

    .yp-title {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-2xl, 1.5rem);
      font-weight: 700;
      color: var(--color-text-primary, ${t.cTextPrimary});
      margin: 0;
      line-height: 1.2;
    }

    .yp-header-actions {
      display: flex;
      align-items: center;
      gap: var(--space-1, 0.25rem);
    }

    .yp-action-btn {
      width: var(--space-10, 2.5rem);
      height: var(--space-10, 2.5rem);
      border: none;
      background: transparent;
      border-radius: var(--radius-full, 50%);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-text-muted, ${t.cTextMuted});
      transition: background ${DURATION.FAST}ms, color ${DURATION.FAST}ms;
    }

    .yp-action-btn:hover {
      background: var(--color-bg-tertiary, ${t.cBgHover});
      color: var(--persona-text);
    }

    .yp-action-btn:focus-visible {
      outline: 2px solid var(--persona-primary, ${t.cPersonaPrimary});
      outline-offset: 2px;
    }

    .yp-close {
      width: var(--space-11, 2.75rem);
      height: var(--space-11, 2.75rem);
      border: none;
      background: transparent;
      border-radius: var(--radius-full, 50%);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-text-muted, ${t.cTextMuted});
      transition: background ${DURATION.FAST}ms, color ${DURATION.FAST}ms;
    }

    .yp-close:hover {
      background: var(--color-bg-tertiary, ${t.cBgHover});
      color: var(--color-text-primary, ${t.cTextPrimary});
    }

    .yp-close:focus-visible {
      outline: 2px solid var(--persona-primary, ${t.cPersonaPrimary});
      outline-offset: 2px;
    }
`;
}

function getSearchAndFilterStyles(t: YourPeopleCssTokens): string {
  return `
    /* Search */
    .yp-search {
      position: relative;
    }

    .yp-search-icon {
      position: absolute;
      left: var(--space-3, 0.75rem);
      top: 50%;
      transform: translateY(-50%);
      color: var(--color-text-muted, ${t.cTextMuted});
      pointer-events: none;
    }

    .yp-search-icon svg {
      width: 18px;
      height: 18px;
    }

    .yp-search-input {
      width: 100%;
      padding: var(--space-2-5, 0.625rem) var(--space-3, 0.75rem) var(--space-2-5, 0.625rem) var(--space-10, 2.5rem);
      border: 1px solid var(--color-border, ${t.cBorderInput});
      border-radius: var(--radius-lg, 1rem);
      font-size: var(--text-sm, 0.875rem);
      background: var(--color-background-elevated, ${t.cBgElevated});
      color: var(--color-text-primary, ${t.cTextPrimary});
      outline: none;
      transition: border-color ${DURATION.FAST}ms, box-shadow ${DURATION.FAST}ms;
    }

    .yp-search-input:focus {
      border-color: var(--persona-primary, ${t.cPersonaPrimary});
      box-shadow: ${t.sFocusSubtle};
    }

    .yp-search-input::placeholder {
      color: var(--color-text-muted, ${t.cTextMuted});
    }

    /* Filters */
    .yp-filters {
      display: flex;
      gap: var(--space-2, 0.5rem);
      margin-top: var(--space-3, 0.75rem);
    }

    .yp-filter {
      padding: var(--space-1-5, 0.375rem) var(--space-3, 0.75rem);
      border: 1px solid var(--color-border, ${t.cBorderInput});
      border-radius: var(--radius-full, 50%);
      background: transparent;
      font-size: var(--text-xs, 0.75rem);
      font-weight: 500;
      color: var(--color-text-muted, ${t.cTextMuted});
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .yp-filter:hover {
      border-color: var(--color-text-muted, ${t.cTextMutedDark});
      color: var(--color-text-secondary, ${t.cTextSecondary});
    }

    .yp-filter.active {
      background: var(--persona-primary, ${t.cPersonaPrimary});
      border-color: var(--persona-primary, ${t.cPersonaPrimary});
      color: white;
    }

    .yp-filter:focus-visible {
      outline: 2px solid var(--persona-primary, ${t.cPersonaPrimary});
      outline-offset: 2px;
    }
`;
}

export function getYourPeopleLayoutStyles(
  t: YourPeopleCssTokens,
  rules: YourPeopleFixedRules
): string {
  return `${getOverlayAndHeaderStyles(t, rules)}${getSearchAndFilterStyles(t)}`;
}
