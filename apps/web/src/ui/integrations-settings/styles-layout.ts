/**
 * Modal shell, header, capabilities bar, section header, and status badge styles
 * for Integrations Settings UI.
 *
 * @module ui/integrations-settings/styles-layout
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { IntegrationsCssTokens } from './types.js';

function getModalAndHeaderStyles(t: IntegrationsCssTokens): string {
  return `
      /* ========================================================================
         INTEGRATIONS SETTINGS MODAL
         ======================================================================== */
      .integrations-settings {
        position: fixed;
        inset: 0;
        z-index: var(--z-modal);
        pointer-events: none;
        visibility: hidden;
      }

      .integrations-settings--visible {
        pointer-events: auto;
        visibility: visible;
      }

      .integrations-settings__backdrop {
        position: absolute;
        inset: 0;
        background: ${t.cBackdrop};
        opacity: 0;
        transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD};
      }

      .integrations-settings--visible .integrations-settings__backdrop {
        opacity: 1;
      }

      .integrations-settings__card {
        position: absolute;
        top: 50%;
        left: 50%;
        transform: translate(-50%, -50%) scale(0.95);
        width: 90%;
        max-width: clamp(364px, 90vw, 520px);
        max-height: 85vh;
        background: var(--color-bg-elevated, ${t.cBgElevated});
        border: 1px solid var(--color-border-subtle, ${t.cBorder08});
        border-radius: var(--radius-xl, 20px);
        box-shadow: ${t.sCard};
        display: flex;
        flex-direction: column;
        overflow: hidden;
        opacity: 0;
        transition: all ${DURATION.MODERATE}ms ${EASING.EXPO_OUT};
      }

      .integrations-settings--visible .integrations-settings__card {
        transform: translate(-50%, -50%) scale(1);
        opacity: 1;
      }

      /* Header */
      .integrations-settings__header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: var(--space-5, 20px) var(--space-6, 24px);
        border-bottom: 1px solid var(--color-border-subtle, ${t.cBorder08});
        flex-shrink: 0;
      }

      .integrations-settings__title-wrap {
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
      }

      .integrations-settings__icon-wrap {
        width: 40px;
        height: 40px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: linear-gradient(135deg, var(--color-accent-primary, ${t.cAccentPrimary}), var(--color-accent-secondary, ${t.cAccentSecondary}));
        border-radius: var(--radius-lg, 0.75rem);
        color: white;
      }

      .integrations-settings__icon-wrap svg {
        width: 20px;
        height: 20px;
      }

      .integrations-settings__header h2 {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-lg, 1.125rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary, ${t.cTextPrimary});
        margin: 0;
      }

      .integrations-settings__subtitle {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary, ${t.cTextSecondary});
        margin: 0;
      }

      .integrations-settings__close {
        display: flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        padding: 0;
        background: var(--color-background-tertiary, ${t.cBgTertiary});
        border: none;
        border-radius: var(--radius-full, 9999px);
        color: var(--color-text-secondary, ${t.cTextSecondary});
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }

      .integrations-settings__close:hover {
        background: var(--color-background-secondary, ${t.cBgSecondary});
        color: var(--color-text-primary, ${t.cTextPrimary});
      }

      .integrations-settings__close:focus-visible {
        outline: 2px solid var(--color-accent-primary);
        outline-offset: 2px;
      }

      .integrations-settings__close svg {
        width: 18px;
        height: 18px;
      }`;
}

function getCapabilitiesAndSectionsStyles(t: IntegrationsCssTokens): string {
  return `

      /* Capabilities Bar */
      .integrations-settings__capabilities-bar {
        display: flex;
        align-items: center;
        gap: var(--space-4, 16px);
        padding: var(--space-4, 16px) var(--space-6, 24px);
        background: linear-gradient(135deg, var(--persona-tint, ${t.cPersonaTint}), transparent);
        border-bottom: 1px solid var(--color-border-subtle, ${t.cBorder05});
      }

      .integrations-settings__capabilities-info {
        display: flex;
        align-items: baseline;
        gap: var(--space-2, 8px);
      }

      .integrations-settings__capabilities-count {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-xl, 1.25rem);
        font-weight: var(--font-weight-bold, 700);
        color: var(--color-accent-text, ${t.cAccentPrimary});
      }

      .integrations-settings__capabilities-label {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary, ${t.cTextSecondary});
      }

      .integrations-settings__capabilities-progress {
        flex: 1;
        height: 6px;
        background: var(--color-background-tertiary, ${t.cBgTertiary});
        border-radius: var(--radius-full, 9999px);
        overflow: hidden;
      }

      .integrations-settings__capabilities-fill {
        height: 100%;
        background: linear-gradient(90deg, var(--color-accent-primary, ${t.cAccentPrimary}), var(--color-accent-secondary, ${t.cAccentSecondary}));
        border-radius: var(--radius-full, 9999px);
        transition: width ${DURATION.SLOW}ms ${EASING.STANDARD};
      }

      /* Content */
      .integrations-settings__content {
        flex: 1;
        overflow-y: auto;
        padding: var(--space-4, 16px) var(--space-6, 24px);
      }

      /* Sections */
      .integrations-settings__section {
        padding: var(--space-4, 16px) 0;
        border-bottom: 1px solid var(--color-border-subtle, ${t.cBorder05});
      }

      .integrations-settings__section:last-child {
        border-bottom: none;
      }

      .integrations-settings__section-header {
        display: flex;
        align-items: flex-start;
        gap: var(--space-3, 12px);
        margin-bottom: var(--space-3, 12px);
      }

      .integrations-settings__section-icon {
        width: 32px;
        height: 32px;
        display: flex;
        align-items: center;
        justify-content: center;
        background: var(--color-background-secondary, ${t.cBgSecondary});
        border-radius: var(--radius-md, 0.5rem);
        color: var(--color-accent-primary, ${t.cAccentPrimary});
        flex-shrink: 0;
      }

      .integrations-settings__section-icon svg {
        width: 18px;
        height: 18px;
      }

      .integrations-settings__section-info {
        flex: 1;
      }

      .integrations-settings__section-info h3 {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: var(--text-base, 1rem);
        font-weight: var(--font-weight-semibold, 600);
        color: var(--color-text-primary, ${t.cTextPrimary});
        margin: 0;
      }

      .integrations-settings__section-info p {
        font-family: var(--font-body);
        font-size: var(--text-sm, 0.875rem);
        color: var(--color-text-secondary, ${t.cTextSecondary});
        margin: 0;
      }

      /* Status Badge */
      .integrations-settings__status {
        display: flex;
        align-items: center;
        gap: var(--space-1, 4px);
        padding: var(--space-1, 4px) var(--space-2, 8px);
        border-radius: var(--radius-full, 9999px);
        font-family: var(--font-body);
        font-size: var(--text-xs, 0.75rem);
        font-weight: var(--font-weight-medium, 500);
        flex-shrink: 0;
      }

      .integrations-settings__status svg {
        width: 12px;
        height: 12px;
      }

      .integrations-settings__status--connected {
        background: var(--color-semantic-success-bg, ${t.cSuccessBg});
        color: var(--color-semantic-success, ${t.cSuccess});
      }

      .integrations-settings__status--disconnected {
        background: var(--color-background-tertiary, ${t.cBgTertiary});
        color: var(--color-text-muted, ${t.cTextMuted});
      }`;
}

export function getIntegrationsLayoutStyles(t: IntegrationsCssTokens): string {
  return `${getModalAndHeaderStyles(t)}${getCapabilitiesAndSectionsStyles(t)}`;
}
