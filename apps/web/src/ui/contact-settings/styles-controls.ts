/**
 * Actions, status banners, and quiet-hours control styles for Contact Settings UI.
 *
 * @module ui/contact-settings/styles-controls
 */

import { PHONE_STYLES } from '../contact-settings-phone.js';
import type { ContactSettingsCssTokens } from './types.js';

function getActionAndBannerStyles(t: ContactSettingsCssTokens): string {
  return `

    ${PHONE_STYLES}
    .contact-settings-privacy {
      display: flex;
      align-items: flex-start;
      gap: 0.75rem;
      padding: 1rem;
      background: var(--color-tonal-surface2-background);
      border-radius: 8px;
      margin-top: 0.5rem;
    }

    .contact-settings-privacy-icon {
      flex-shrink: 0;
      width: 18px;
      height: 18px;
      color: var(--color-text-muted);
      margin-top: 1px;
    }

    .contact-settings-privacy-text {
      font-size: ${t.fs075};
      color: var(--color-text-secondary);
      line-height: 1.5;
      margin: 0;
    }

    .contact-settings-actions { /* sticky: Save/Later sat below the fold on most screens */
      position: sticky;
      bottom: 0;
      z-index: 1;
      display: flex;
      gap: 0.75rem;
      padding: 1rem 1.5rem;
      background: var(--color-background-secondary);
      border-radius: 0 0 16px 16px;
    }

    .contact-settings-btn {
      flex: 1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      padding: 0.75rem 1.5rem;
      ${t.fontInherit}
      font-size: ${t.fs1};
      font-weight: 500;
      border-radius: 8px;
      cursor: pointer;
      transition: all ${t.dur200} ${t.easeSpring};
    }

    .contact-settings-btn:focus {
      outline: ${t.fernFocusOutline};
      outline-offset: 2px;
    }

    .contact-settings-btn:active {
      transform: scale(0.98);
    }

    .contact-settings-btn--secondary {
      background: transparent;
      border: 2px solid var(--persona-text);
      color: var(--persona-text);
    }

    .contact-settings-btn--secondary:hover {
      background: ${t.fernTint10};
    }

    .contact-settings-btn--primary {
      background: ${t.ferni};
      border: none;
      color: white;
    }

    .contact-settings-btn--primary:hover {
      background: ${t.ferniDark};
      transform: translateY(-1px);
    }

    .contact-settings-btn--primary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
      transform: none;
    }

    .contact-settings-error {
      padding: 0.75rem 1rem;
      background: ${t.errorBg};
      border-left: 4px solid ${t.errorColor};
      border-radius: 8px;
      color: ${t.errorColor};
      font-size: ${t.fs0875};
      margin-bottom: 1rem;
    }

    .contact-settings-success {
      padding: 0.75rem 1rem;
      background: ${t.fernTint10};
      border-left: 4px solid var(--persona-text);
      border-radius: 8px;
      color: var(--persona-text);
      font-size: ${t.fs0875};
      margin-bottom: 1rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .contact-settings-success svg {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
    }`;
}

function getQuietHoursStyles(t: ContactSettingsCssTokens): string {
  return `

    /* Quiet Hours Section */
    .contact-settings-section {
      margin-top: 1.25rem;
      padding-top: 1.25rem;
      border-top: 1px solid var(--color-border-medium);
    }

    .contact-settings-section-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 1rem;
    }

    .contact-settings-section-title {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: ${t.fs1};
      font-weight: 600;
      color: var(--color-text-primary);
    }

    .contact-settings-section-title svg {
      width: 18px;
      height: 18px;
      color: var(--color-text-muted);
    }

    .contact-settings-toggle {
      position: relative;
      width: 48px;
      height: 28px;
      background: var(--color-border-strong);
      border: none;
      border-radius: 999px;
      cursor: pointer;
      transition: background ${t.dur200};
    }

    .contact-settings-toggle.active {
      background: ${t.ferni};
    }

    .contact-settings-toggle-knob {
      position: absolute;
      top: 3px;
      left: 3px;
      width: 22px;
      height: 22px;
      background: ${t.bgElevated};
      border-radius: 50%;
      box-shadow: ${t.knobShadow};
      transition: transform ${t.dur200} ${t.easeSpring};
    }

    .contact-settings-toggle.active .contact-settings-toggle-knob {
      transform: translateX(20px);
    }

    .contact-settings-time-row {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      margin-top: 0.75rem;
      opacity: 0.5;
      pointer-events: none;
      transition: opacity ${t.dur200};
    }

    /* display:flex above would beat the hidden attribute: keep a row we couldn't load out of sight */
    .contact-settings-time-row[hidden] {
      display: none;
    }

    .contact-settings-time-row.enabled {
      opacity: 1;
      pointer-events: auto;
    }

    .contact-settings-time-label {
      font-size: ${t.fs0875};
      color: var(--color-text-secondary);
      white-space: nowrap;
    }

    .contact-settings-time-select {
      flex: 1;
      padding: 0.75rem 2.5rem 0.75rem 1rem;
      ${t.fontInherit}
      font-size: ${t.fs1};
      border: 2px solid var(--color-border-strong);
      border-radius: 8px;
      background: ${t.bgElevated};
      color: ${t.textPrimary};
      cursor: pointer;
      appearance: none;
      transition: all ${t.dur200};
      background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath fill='%232C2520' opacity='0.5' d='M2 4l4 4 4-4'/%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: right 0.75rem center;
    }

    .contact-settings-time-select:focus {
      outline: none;
      border-color: var(--persona-text);
      box-shadow: ${t.focusRingShadow};
    }

    .contact-settings-quiet-note {
      margin-top: 0.75rem;
      font-size: ${t.fs075};
      color: var(--color-text-muted);
      line-height: 1.5;
    }

    .contact-settings-timezone {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin-top: 0.75rem;
      padding: 0.5rem 0.75rem;
      background: var(--color-tonal-surface2-background);
      border-radius: 8px;
      font-size: ${t.fs075};
      color: var(--color-text-secondary);
    }

    .contact-settings-timezone svg {
      width: 14px;
      height: 14px;
      flex-shrink: 0;
    }
  `;
}

export function getContactSettingsControlsStyles(t: ContactSettingsCssTokens): string {
  return `${getActionAndBannerStyles(t)}${getQuietHoursStyles(t)}`;
}
