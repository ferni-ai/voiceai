/**
 * Empty, add, loading, error, responsive, and reduced-motion styles for Your People UI.
 *
 * @module ui/your-people/styles-states
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { YourPeopleCssTokens } from './types.js';

function getEmptyAndButtonStyles(t: YourPeopleCssTokens): string {
  return `
    /* =========================================================================
       EMPTY & ADD STATES
       ========================================================================= */
    
    .yp-empty {
      text-align: center;
      padding: var(--space-10, 2.5rem) var(--space-6, 1.5rem);
    }

    .yp-empty-icon {
      width: 56px;
      height: 56px;
      margin: 0 auto var(--space-4, 1rem);
      color: var(--color-text-muted, ${t.cTextMuted});
      opacity: 0.4;
    }

    .yp-empty-title {
      font-size: var(--text-lg, 1.125rem);
      font-weight: 600;
      color: var(--color-text-secondary, ${t.cTextSecondary});
      margin-bottom: var(--space-2, 0.5rem);
    }

    .yp-empty-text {
      font-size: var(--text-sm, 0.875rem);
      color: var(--color-text-muted, ${t.cTextMuted});
      line-height: 1.5;
      max-width: min(280px, 100%);
      margin: 0 auto;
    }

    .yp-add-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2, 0.5rem);
      width: 100%;
      padding: var(--space-3, 0.75rem);
      margin: var(--space-4, 1rem) 0 0;
      border: 2px dashed var(--color-border, ${t.cBorderDashed});
      border-radius: var(--radius-lg, 1rem);
      background: transparent;
      color: var(--color-text-muted, ${t.cTextMuted});
      font-size: var(--text-sm, 0.875rem);
      font-weight: 500;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .yp-add-btn:hover {
      border-color: var(--persona-primary, ${t.cPersonaPrimary});
      color: var(--persona-text);
      background: var(--persona-tint, ${t.cTint03});
    }

    .yp-add-btn:focus-visible {
      outline: 2px solid var(--persona-primary, ${t.cPersonaPrimary});
      outline-offset: 2px;
    }

    .yp-add-btn svg {
      width: 18px;
      height: 18px;
    }

    .yp-secondary-btn {
      background: var(--color-background-elevated, ${t.cSecondaryBg});
      color: var(--color-text-secondary, ${t.cSecondaryText});
      border: 1px solid var(--color-border-subtle, ${t.cSecondaryBorder});
    }

    .yp-secondary-btn:hover {
      background: var(--color-background-tertiary, ${t.cSecondaryHoverBg});
      color: var(--color-text-primary, ${t.cTextPrimary});
    }

    .yp-action-buttons {
      display: flex;
      flex-direction: column;
      gap: var(--space-2, 8px);
    }
`;
}

function getLoadingAndMediaStyles(t: YourPeopleCssTokens): string {
  return `
    /* =========================================================================
       LOADING
       ========================================================================= */
    
    .yp-loading {
      text-align: center;
      padding: var(--space-10, 2.5rem);
      color: var(--color-text-muted, ${t.cTextMuted});
      font-size: var(--text-sm, 0.875rem);
    }

    .yp-error {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: var(--space-4, 1rem);
      padding: var(--space-10, 2.5rem);
      text-align: center;
    }

    .yp-error-icon {
      color: var(--color-warning, ${t.cWarning});
      opacity: 0.8;
    }

    .yp-error-message {
      color: var(--color-text-muted, ${t.cTextMuted});
      font-size: var(--text-sm, 0.875rem);
    }

    .yp-error-retry {
      background: var(--color-accent, ${t.cAccent});
      color: var(--color-text-on-accent);
      border: none;
      border-radius: var(--radius-md, 0.5rem);
      padding: var(--space-2, 0.5rem) var(--space-4, 1rem);
      font-size: var(--text-sm, 0.875rem);
      cursor: pointer;
      transition: background ${DURATION.FAST}ms ${EASING.STANDARD};
    }

    .yp-error-retry:hover {
      background: var(--color-accent-hover, ${t.cPersonaPrimary});
    }

    /* =========================================================================
       RESPONSIVE
       ========================================================================= */
    
    @media (max-width: 640px) {
      .your-people-panel {
        width: 100%;
        max-width: none;
        max-height: 95vh;
        border-radius: var(--radius-xl, 1.25rem) var(--radius-xl, 1.25rem) 0 0;
        margin-top: auto;
      }

      .yp-filters {
        overflow-x: auto;
        padding-bottom: var(--space-1, 0.25rem);
      }

      .yp-filter {
        white-space: nowrap;
      }
    }

    /* =========================================================================
       REDUCED MOTION
       ========================================================================= */
    
    @media (prefers-reduced-motion: reduce) {
      .your-people-overlay,
      .your-people-panel,
      .yp-person,
      .yp-nudge,
      .yp-filter,
      .yp-add-btn,
      .yp-close {
        transition: none;
      }
    }
  `;
}

export function getYourPeopleStateStyles(t: YourPeopleCssTokens): string {
  return `${getEmptyAndButtonStyles(t)}${getLoadingAndMediaStyles(t)}`;
}
