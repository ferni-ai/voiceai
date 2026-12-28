/**
 * Midnight theme, responsive, and reduced-motion styles for Integrations Settings UI.
 *
 * @module ui/integrations-settings/styles-theme
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { IntegrationsCssTokens } from './types.js';

function getSocialGraphStyles(t: IntegrationsCssTokens): string {
  return `

      /* Social Graph */
      .integrations-settings__social-info {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-3, 12px);
        background: var(--color-background-secondary, ${t.cBgSecondary});
        border-radius: var(--radius-md, 0.5rem);
        margin-bottom: var(--space-3, 12px);
      }

      .integrations-settings__social-stat {
        display: flex;
        align-items: baseline;
        gap: var(--space-2, 8px);
      }

      .integrations-settings__stat-number {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-accent-text, ${t.cAccentPrimary});
      }

      .integrations-settings__stat-label {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary, ${t.cTextSecondary});
      }

      .integrations-settings__social-actions {
        display: flex;
        gap: var(--space-2, 8px);
      }

      .integrations-settings__text-btn {
        padding: var(--space-1, 4px) var(--space-2, 8px);
        background: transparent;
        border: none;
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        color: var(--color-accent-text, ${t.cAccentPrimary});
        cursor: pointer;
        text-decoration: underline;
        text-underline-offset: 2px;
        transition: color ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .integrations-settings__text-btn:hover {
        color: var(--color-accent-primary, ${t.cAccentPrimary});
      }

      .integrations-settings__text-btn:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 2px;
      }

      .integrations-settings__text-btn--danger {
        color: var(--color-semantic-error, ${t.cError});
      }

      .integrations-settings__text-btn--danger:hover {
        color: var(--color-semantic-error-dark, ${t.cErrorDark});
      }`;
}

function getMidnightAndMediaStyles(t: IntegrationsCssTokens): string {
  return `

      /* ========================================================================
         DARK THEME
         ======================================================================== */
      [data-theme="midnight"] .integrations-settings__backdrop {
        background: var(--backdrop-modal, ${t.cDarkBackdrop});
      }

      [data-theme="midnight"] .integrations-settings__card {
        background: var(--color-background-elevated, ${t.cDarkElevated});
      }

      [data-theme="midnight"] .integrations-settings__header h2 {
        color: var(--color-text-primary, ${t.cDarkTextPrimary});
      }

      [data-theme="midnight"] .integrations-settings__subtitle {
        color: var(--color-text-secondary, ${t.cDarkTextSecondary});
      }

      [data-theme="midnight"] .integrations-settings__close {
        background: var(--color-background-tertiary, ${t.cDarkBgTertiary});
        color: var(--color-text-secondary, ${t.cDarkTextSecondary});
      }

      [data-theme="midnight"] .integrations-settings__close:hover {
        background: var(--color-background-secondary, ${t.cDarkBgSecondary});
        color: var(--color-text-primary, ${t.cDarkTextPrimary});
      }

      [data-theme="midnight"] .integrations-settings__section-icon {
        background: var(--color-background-secondary, ${t.cDarkBgSecondary});
        color: var(--color-accent-secondary, ${t.cDarkAccentSecondary});
      }

      [data-theme="midnight"] .integrations-settings__section-info h3 {
        color: var(--color-text-primary, ${t.cDarkTextPrimary});
      }

      [data-theme="midnight"] .integrations-settings__section-info p {
        color: var(--color-text-secondary, ${t.cDarkTextSecondary});
      }

      [data-theme="midnight"] .integrations-settings__status--disconnected {
        background: var(--color-background-tertiary, ${t.cDarkBgTertiary});
        color: var(--color-text-muted, ${t.cDarkTextMuted});
      }

      [data-theme="midnight"] .integrations-settings__connected-info {
        background: var(--color-background-secondary, ${t.cDarkBgSecondary});
      }

      [data-theme="midnight"] .integrations-settings__platform-name {
        color: var(--color-text-primary, ${t.cDarkTextPrimary});
      }

      [data-theme="midnight"] .integrations-settings__profile-headline {
        color: var(--color-text-muted, ${t.cDarkTextMuted});
      }

      [data-theme="midnight"] .integrations-settings__platform-btn {
        background: var(--color-background-secondary, ${t.cDarkBgSecondary});
        color: var(--color-text-primary, ${t.cDarkTextPrimary});
      }

      [data-theme="midnight"] .integrations-settings__platform-btn:hover {
        background: var(--color-background-tertiary, ${t.cDarkBgTertiary});
      }

      [data-theme="midnight"] .integrations-settings__connect-btn {
        background: var(--color-accent-secondary, ${t.cDarkAccentSecondary});
      }

      [data-theme="midnight"] .integrations-settings__connect-btn:hover {
        background: var(--color-accent-primary, ${t.cAccentSecondary});
      }

      [data-theme="midnight"] .integrations-settings__privacy-note {
        background: var(--color-background-secondary, ${t.cDarkBgSecondary});
        color: var(--color-text-muted, ${t.cDarkTextMuted});
      }

      [data-theme="midnight"] .integrations-settings__capability {
        background: var(--color-background-tertiary, ${t.cDarkBgTertiary});
        color: var(--color-text-muted, ${t.cDarkTextMuted});
      }

      [data-theme="midnight"] .integrations-settings__social-info {
        background: var(--color-background-secondary, ${t.cDarkBgSecondary});
      }

      [data-theme="midnight"] .integrations-settings__stat-label,
      [data-theme="midnight"] .integrations-settings__capabilities-label {
        color: var(--color-text-secondary, ${t.cDarkTextSecondary});
      }

      /* ========================================================================
         RESPONSIVE
         ======================================================================== */
      @media (max-width: 480px) {
        .integrations-settings__card {
          width: 100%;
          max-width: none;
          max-height: 100vh;
          border-radius: 0;
        }

        .integrations-settings__header {
          padding: var(--space-4, 16px);
        }

        .integrations-settings__content {
          padding: var(--space-4, 16px);
        }
      }

      /* ========================================================================
         REDUCED MOTION
         ======================================================================== */
      @media (prefers-reduced-motion: reduce) {
        .integrations-settings__backdrop {
          transition: none ${t.imp};
        }

        .integrations-settings__card {
          transition: none ${t.imp};
        }
      }
    `;
}

export function getIntegrationsThemeStyles(t: IntegrationsCssTokens): string {
  return `${getSocialGraphStyles(t)}${getMidnightAndMediaStyles(t)}`;
}
