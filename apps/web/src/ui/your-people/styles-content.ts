/**
 * Nudges and people-list styles for Your People UI.
 *
 * @module ui/your-people/styles-content
 */

import { DURATION } from '../../config/animation-constants.js';
import type { YourPeopleCssTokens, YourPeopleFixedRules } from './types.js';

function getNudgesStyles(t: YourPeopleCssTokens, rules: YourPeopleFixedRules): string {
  return `
    /* =========================================================================
       NUDGES SECTION (Who needs your attention)
       ========================================================================= */
    
${rules.nudgesHeader}

    .yp-nudges-header svg {
      width: 16px;
      height: 16px;
    }

    .yp-nudge {
      display: flex;
      align-items: center;
      gap: var(--space-3, 0.75rem);
      padding: var(--space-3, 0.75rem);
      background: var(--color-background-elevated, ${t.cBgElevated});
      border-radius: var(--radius-lg, 1rem);
      margin-bottom: var(--space-2, 0.5rem);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
      border: 1px solid transparent;
    }

    .yp-nudge:hover,
    .yp-nudge:focus {
      border-color: var(--persona-primary, ${t.cPersonaPrimary});
      outline: none;
    }

    .yp-nudge:focus-visible {
      box-shadow: ${t.sFocusPersona};
    }

    .yp-nudge:last-child {
      margin-bottom: 0;
    }

    .yp-nudge-avatar {
      width: 40px;
      height: 40px;
      border-radius: var(--radius-full, 50%);
      background: linear-gradient(
        135deg,
        var(--persona-primary, ${t.cPersonaPrimary}),
        var(--persona-secondary, ${t.cPersonaSecondary})
      );
      color: white;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 600;
      font-size: var(--text-sm, 0.875rem);
      flex-shrink: 0;
    }

    .yp-nudge-content {
      flex: 1;
      min-width: 0;
    }

    .yp-nudge-name {
      font-weight: 600;
      font-size: var(--text-sm, 0.875rem);
      color: var(--color-text-primary, ${t.cTextPrimary});
    }

    .yp-nudge-reason {
      font-size: var(--text-xs, 0.75rem);
      color: var(--color-text-secondary, ${t.cTextSecondary});
      margin-top: var(--space-0-5, 0.125rem);
    }

    .yp-nudge-badge {
      padding: var(--space-1, 0.25rem) var(--space-2, 0.5rem);
      border-radius: var(--radius-full, 50%);
      font-size: var(--text-xxs, 0.625rem);
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.03em;
    }

    .yp-nudge-badge.high {
      background: ${t.cErrorBg};
      color: var(--color-semantic-error, ${t.cError});
    }

${rules.nudgeBadgeMedium}

    .yp-nudge-arrow {
      color: var(--color-text-muted, ${t.cTextMuted});
    }
`;
}

function getPeopleListStyles(t: YourPeopleCssTokens): string {
  return `
    /* =========================================================================
       PEOPLE LIST
       ========================================================================= */
    
    .yp-content {
      flex: 1;
      overflow-y: auto;
    }

    .yp-section {
      padding: var(--space-4, 1rem) var(--space-6, 1.5rem);
    }

    .yp-section + .yp-section {
      border-top: 1px solid var(--color-border, ${t.cBgHover});
    }

    .yp-section-title {
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--color-text-muted, ${t.cTextMuted});
      margin-bottom: var(--space-3, 0.75rem);
    }

    .yp-person {
      display: flex;
      align-items: center;
      gap: var(--space-3, 0.75rem);
      padding: var(--space-3, 0.75rem);
      margin: 0 calc(-1 * var(--space-3, 0.75rem));
      border-radius: var(--radius-lg, 1rem);
      cursor: pointer;
      transition: background ${DURATION.FAST}ms;
    }

    .yp-person:hover,
    .yp-person:focus {
      background: var(--color-bg-tertiary, ${t.cHover04});
      outline: none;
    }

    .yp-person:focus-visible {
      box-shadow: ${t.sFocusPersona};
      border-radius: var(--radius-lg, 0.75rem);
    }

    .yp-person:active {
      background: var(--persona-tint, ${t.cTint08});
    }

    .yp-person-avatar {
      width: 48px;
      height: 48px;
      border-radius: var(--radius-full, 50%);
      background: linear-gradient(
        135deg,
        var(--persona-primary, ${t.cPersonaPrimary}),
        var(--persona-secondary, ${t.cPersonaSecondary})
      );
      color: white;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 700;
      font-size: var(--text-base, 1rem);
      flex-shrink: 0;
    }

    .yp-person-info {
      flex: 1;
      min-width: 0;
    }

    .yp-person-name {
      font-weight: 600;
      font-size: var(--text-sm, 0.875rem);
      color: var(--color-text-primary, ${t.cTextPrimary});
      display: flex;
      align-items: center;
      gap: var(--space-2, 0.5rem);
    }

    .yp-person-trend {
      display: flex;
      align-items: center;
    }

    .yp-person-trend.growing { color: var(--persona-text); }
    .yp-person-trend.fading { color: var(--color-semantic-error, ${t.cError}); }

    .yp-person-meta {
      font-size: var(--text-xs, 0.75rem);
      color: var(--color-text-muted, ${t.cTextMuted});
      margin-top: var(--space-0-5, 0.125rem);
      display: flex;
      align-items: center;
      gap: var(--space-2, 0.5rem);
    }

    .yp-person-upcoming {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1, 0.25rem);
      padding: var(--space-0-5, 0.125rem) var(--space-2, 0.5rem);
      background: var(--persona-tint, ${t.cTint08});
      border-radius: var(--radius-full, 50%);
      font-size: var(--text-xxs, 0.625rem);
      font-weight: 600;
      color: var(--persona-text);
    }

    .yp-person-upcoming svg {
      width: 10px;
      height: 10px;
    }

    .yp-person-strength {
      width: 6px;
      height: 6px;
      border-radius: var(--radius-full, 50%);
      flex-shrink: 0;
    }

    .yp-person-arrow {
      color: var(--color-text-muted, ${t.cTextMuted});
      flex-shrink: 0;
    }
`;
}

export function getYourPeopleContentStyles(
  t: YourPeopleCssTokens,
  rules: YourPeopleFixedRules
): string {
  return `${getNudgesStyles(t, rules)}${getPeopleListStyles(t)}`;
}
