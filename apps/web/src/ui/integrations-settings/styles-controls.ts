/**
 * Connected info, platform buttons, connect CTA, capabilities list, and social
 * graph styles for Integrations Settings UI.
 *
 * @module ui/integrations-settings/styles-controls
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { IntegrationsCssTokens } from './types.js';

function getConnectedAndPlatformsStyles(t: IntegrationsCssTokens): string {
  return `

      /* Connected Info */
      .integrations-settings__connected-info {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-3, 12px);
        background: var(--color-background-secondary, ${t.cBgSecondary});
        border-radius: var(--radius-md, 0.5rem);
        margin-bottom: var(--space-3, 12px);
      }

      .integrations-settings__platform-name {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-primary, ${t.cTextPrimary});
      }

      .integrations-settings__profile-headline {
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, ${t.cTextMuted});
        margin: 0 0 var(--space-3, 12px) 0;
        padding: 0 var(--space-3, 12px);
        line-height: 1.4;
      }

      .integrations-settings__disconnect-btn {
        display: flex;
        align-items: center;
        gap: var(--space-1, 4px);
        padding: var(--space-1, 4px) var(--space-2, 8px);
        background: transparent;
        border: 1px solid var(--color-border-subtle, ${t.cBorder20});
        border-radius: var(--radius-md, 0.5rem);
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-secondary, ${t.cTextSecondary});
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .integrations-settings__disconnect-btn:hover {
        background: var(--color-semantic-error-bg, ${t.cErrorBg});
        border-color: var(--color-semantic-error, ${t.cError});
        color: var(--color-semantic-error, ${t.cError});
      }

      .integrations-settings__disconnect-btn:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 2px;
      }

      .integrations-settings__disconnect-btn svg {
        width: 12px;
        height: 12px;
      }

      /* Platform Buttons */
      .integrations-settings__platforms {
        display: flex;
        flex-direction: column;
        gap: var(--space-2, 8px);
      }

      .integrations-settings__platform-btn {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
        width: 100%;
        padding: var(--space-3, 12px);
        background: var(--color-background-secondary, ${t.cBgSecondary});
        border: 1px solid transparent;
        border-radius: var(--radius-md, 0.5rem);
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-primary, ${t.cTextPrimary});
        cursor: pointer;
        text-align: left;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .integrations-settings__platform-btn:hover {
        background: var(--color-background-tertiary, ${t.cBgTertiary});
        border-color: var(--color-border-subtle, ${t.cBorder10});
      }

      .integrations-settings__platform-btn:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 2px;
      }

      .integrations-settings__platform-btn--disabled {
        cursor: not-allowed;
        opacity: 0.7;
      }

      .integrations-settings__platform-btn--disabled:hover {
        background: var(--color-background-secondary, ${t.cBgSecondary});
        border-color: transparent;
      }

      .integrations-settings__coming-soon-badge {
        margin-left: auto;
        padding: 2px 8px;
        font-size: ${t.fsBadge};
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-muted, ${t.cTextMuted});
        background: var(--color-background-tertiary, ${t.cBgTertiary});
        border-radius: var(--radius-sm, 4px);
        text-transform: uppercase;
        letter-spacing: 0.03em;
      }

      .integrations-settings__platform-icon {
        width: 24px;
        height: 24px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--color-accent-primary, ${t.cAccentPrimary});
      }

      .integrations-settings__platform-icon svg {
        width: 18px;
        height: 18px;
      }

      .integrations-settings__platform-btn > span:last-of-type {
        flex: 1;
      }

      .integrations-settings__platform-btn > svg:last-child {
        width: 16px;
        height: 16px;
        color: var(--color-text-muted, ${t.cTextMuted});
      }`;
}

function getConnectAndSocialStyles(t: IntegrationsCssTokens): string {
  return `

      /* Connect Button */
      .integrations-settings__connect-btn {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: var(--space-2, 8px);
        width: 100%;
        padding: var(--space-3, 12px);
        background: var(--color-accent-primary, ${t.cAccentPrimary});
        border: none;
        border-radius: var(--radius-md, 0.5rem);
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        font-weight: var(--font-weight-medium, 500);
        color: var(--color-text-on-accent);
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .integrations-settings__connect-btn:hover {
        background: var(--color-accent-secondary, ${t.cAccentSecondary});
      }

      .integrations-settings__connect-btn:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 2px;
      }

      .integrations-settings__connect-btn svg {
        width: 16px;
        height: 16px;
      }

      /* Privacy Note */
      .integrations-settings__privacy-note {
        display: flex;
        align-items: flex-start;
        gap: var(--space-2, 8px);
        margin-top: var(--space-3, 12px);
        padding: var(--space-3, 12px);
        background: var(--color-background-secondary, ${t.cBgSecondary});
        border-radius: var(--radius-md, 0.5rem);
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, ${t.cTextMuted});
        line-height: 1.5;
      }

      .integrations-settings__privacy-note svg {
        width: 14px;
        height: 14px;
        flex-shrink: 0;
        margin-top: 1px;
        color: var(--color-accent-primary, ${t.cAccentPrimary});
      }

      /* Capabilities List */
      .integrations-settings__capabilities-list {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2, 8px);
        margin-bottom: var(--space-2, 8px);
      }

      .integrations-settings__capability {
        display: flex;
        align-items: center;
        gap: var(--space-1, 4px);
        padding: var(--space-1, 4px) var(--space-2, 8px);
        background: var(--color-background-tertiary, ${t.cBgTertiary});
        border-radius: var(--radius-full, 9999px);
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-text-muted, ${t.cTextMuted});
      }

      .integrations-settings__capability--active {
        background: var(--color-semantic-success-bg, ${t.cSuccessBg});
        color: var(--color-semantic-success, ${t.cSuccess});
      }

      .integrations-settings__capability-icon {
        width: 12px;
        height: 12px;
        display: flex;
        align-items: center;
        justify-content: center;
      }

      .integrations-settings__capability-icon svg {
        width: 10px;
        height: 10px;
      }`;
}

export function getIntegrationsControlsStyles(t: IntegrationsCssTokens): string {
  return `${getConnectedAndPlatformsStyles(t)}${getConnectAndSocialStyles(t)}`;
}
