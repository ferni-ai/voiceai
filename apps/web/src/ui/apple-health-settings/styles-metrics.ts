/**
 * Health metric grids, disconnect button, loading, dark theme, and reduced-motion
 * styles for Apple Health Settings UI.
 *
 * @module ui/apple-health-settings/styles-metrics
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { AppleHealthCssTokens } from './types.js';

function getMetricsSectionStyles(t: AppleHealthCssTokens): string {
  return `

    .apple-health-settings__refresh {
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: transparent;
      border: none;
      border-radius: var(--radius-md);
      color: var(--color-text-secondary);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
    }

    .apple-health-settings__refresh:hover {
      background: var(--color-background-tertiary);
      color: var(--color-text-primary);
    }

    .apple-health-settings__refresh:focus-visible {
      outline: 2px solid var(--color-accent-primary);
      outline-offset: 2px;
    }

    .apple-health-settings__refresh svg {
      width: 16px;
      height: 16px;
    }

    .apple-health-settings__refresh--spinning svg {
      animation: ${t.animSpin};
    }

    @keyframes apple-health-spin {
      to { transform: rotate(360deg); }
    }

    /* Data sections */
    .apple-health-settings__section {
      margin-bottom: var(--space-6, 24px);
    }

    .apple-health-settings__section:last-child {
      margin-bottom: 0;
    }

    .apple-health-settings__section-header {
      display: flex;
      align-items: center;
      gap: var(--space-2, 8px);
      margin-bottom: var(--space-3, 12px);
    }

    .apple-health-settings__section-icon {
      width: 24px;
      height: 24px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: ${t.cBrandPrimary};
    }

    .apple-health-settings__section-icon svg {
      width: 18px;
      height: 18px;
    }

    .apple-health-settings__section-title {
      font-family: var(--font-display);
      font-size: var(--text-base);
      font-weight: var(--font-weight-semibold, 600);
      color: var(--color-text-primary);
      margin: 0;
    }

    .apple-health-settings__metrics {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: var(--space-3, 12px);
    }

    .apple-health-settings__metric {
      background: ${t.cBgSecondary};
      border-radius: var(--radius-md);
      padding: var(--space-3, 12px);
    }

    .apple-health-settings__metric-value {
      font-family: var(--font-display);
      font-size: var(--text-lg, 1.125rem);
      font-weight: var(--font-weight-semibold, 600);
      color: var(--color-text-primary);
    }

    .apple-health-settings__metric-label {
      font-size: var(--text-xs);
      color: var(--color-text-secondary);
    }

    /* Large metric */
    .apple-health-settings__metric--large {
      grid-column: span 2;
      display: flex;
      align-items: center;
      gap: var(--space-4, 16px);
    }

    .apple-health-settings__metric--large .apple-health-settings__metric-icon {
      width: 48px;
      height: 48px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: linear-gradient(135deg, ${t.cBrandPrimary20}, ${t.cBrandSecondary20});
      border-radius: var(--radius-lg);
      color: ${t.cBrandPrimary};
      flex-shrink: 0;
    }

    .apple-health-settings__metric--large .apple-health-settings__metric-icon svg {
      width: 24px;
      height: 24px;
    }

    .apple-health-settings__metric--large .apple-health-settings__metric-value {
      font-size: var(--text-2xl, 1.5rem);
    }`;
}

function getActionsAndThemeStyles(t: AppleHealthCssTokens): string {
  return `

    /* Disconnect button */
    .apple-health-settings__disconnect {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2, 8px);
      width: 100%;
      padding: var(--space-3, 12px);
      background: transparent;
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md);
      font-family: var(--font-body);
      font-size: var(--text-sm);
      color: var(--color-text-secondary);
      cursor: pointer;
      margin-top: var(--space-6, 24px);
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
    }

    .apple-health-settings__disconnect:hover {
      background: var(--color-semantic-error-bg, ${t.cErrorBg});
      border-color: var(--color-semantic-error);
      color: var(--color-semantic-error);
    }

    .apple-health-settings__disconnect:focus-visible {
      outline: 2px solid var(--color-accent-primary);
      outline-offset: 2px;
    }

    .apple-health-settings__disconnect svg {
      width: 16px;
      height: 16px;
    }

    /* Loading state */
    .apple-health-settings__loading {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: var(--space-12, 48px) var(--space-4, 16px);
    }

    .apple-health-settings__spinner {
      width: 40px;
      height: 40px;
      border: 3px solid var(--color-border-subtle);
      border-top-color: ${t.cBrandPrimary};
      border-radius: var(--radius-full);
      animation: ${t.animSpin};
      margin-bottom: var(--space-4, 16px);
    }

    /* No data state */
    .apple-health-settings__no-data {
      text-align: center;
      padding: var(--space-6, 24px);
      color: var(--color-text-secondary);
      font-size: var(--text-sm);
    }

    /* Dark theme */
    [data-theme="midnight"] .apple-health-settings__panel {
      background: ${t.cDarkElevated};
    }

    [data-theme="midnight"] .apple-health-settings__title h2 {
      color: ${t.cDarkTextPrimary};
    }

    [data-theme="midnight"] .apple-health-settings__status,
    [data-theme="midnight"] .apple-health-settings__metric,
    [data-theme="midnight"] .apple-health-settings__instructions {
      background: ${t.cDarkBgSecondary};
    }

    /* Reduced motion */
    @media (prefers-reduced-motion: reduce) {
      .apple-health-settings,
      .apple-health-settings__panel {
        transition: none;
      }

      .apple-health-settings__spinner,
      .apple-health-settings__refresh--spinning svg {
        animation: none;
      }
    }
  `;
}

export function getAppleHealthMetricsStyles(t: AppleHealthCssTokens): string {
  return `${getMetricsSectionStyles(t)}${getActionsAndThemeStyles(t)}`;
}
