/**
 * Modal shell, header, form inputs, and verification styles for Contact Settings UI.
 *
 * @module ui/contact-settings/styles-base
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { ContactSettingsCssTokens } from './types.js';

function getModalHeaderStyles(t: ContactSettingsCssTokens): string {
  return `
    .contact-settings-overlay {
      position: fixed;
      inset: 0;
      z-index: var(--z-tooltip);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD};
      pointer-events: none;
    }

    .contact-settings-overlay.open {
      opacity: 1;
      pointer-events: auto;
    }

    .contact-settings-backdrop {
      position: absolute;
      inset: 0;
      background: ${t.backdrop};
      backdrop-filter: blur(var(--glass-blur-subtle, 8px));
    }

    .contact-settings-modal {
      position: relative;
      width: 90%;
      max-width: clamp(308px, 90vw, 440px);
      max-height: 90vh;
      overflow-y: auto;
      background: ${t.bgElevated};
      border: 1px solid ${t.borderSubtle};
      border-radius: 16px;
      box-shadow: ${t.shadowXl};
      transform: scale(0.95) translateY(10px);
      transition: transform ${DURATION.NORMAL}ms ${EASING.SPRING};
    }

    .contact-settings-overlay.open .contact-settings-modal {
      transform: scale(1) translateY(0);
    }

    .contact-settings-header {
      padding: 1.5rem;
      text-align: center;
      border-bottom: 1px solid var(--color-border-medium);
    }

    .contact-settings-icon {
      width: 48px;
      height: 48px;
      margin: 0 auto 0.75rem;
      padding: 12px;
      background: linear-gradient(135deg, ${t.ferni}, ${t.ferniDark});
      border-radius: 50%;
      color: white;
    }

    .contact-settings-icon svg {
      width: 24px;
      height: 24px;
    }

    .contact-settings-eyebrow {
      font-size: ${t.fs075};
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--color-text-muted);
      margin-bottom: 0.25rem;
    }

    .contact-settings-title {
      font-size: ${t.fs125};
      font-weight: 600;
      color: var(--color-text-primary);
      margin: 0 0 0.5rem;
    }

    .contact-settings-subtitle {
      font-size: ${t.fs0875};
      color: var(--color-text-secondary);
      line-height: 1.5;
      margin: 0;
    }

    .contact-settings-close {
      position: absolute;
      top: 1rem;
      inset-inline-end: 1rem;
      width: 32px;
      height: 32px;
      padding: 0.5rem;
      background: transparent;
      border: none;
      border-radius: 8px;
      color: ${t.textMuted};
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background ${t.dur200};
    }

    .contact-settings-close:hover {
      background: var(--color-tonal-surface-hover-background);
    }

    .contact-settings-close svg {
      width: 20px;
      height: 20px;
    }`;
}

function getFormAndVerificationStyles(t: ContactSettingsCssTokens): string {
  return `

    .contact-settings-content {
      padding: 1.5rem;
    }

    .contact-settings-form {
      display: flex;
      flex-direction: column;
      gap: 1.25rem;
    }

    .contact-settings-field {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .contact-settings-label {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      font-size: ${t.fs0875};
      font-weight: 500;
      color: var(--color-text-secondary);
    }

    .contact-settings-label svg {
      width: 18px;
      height: 18px;
      color: var(--color-text-muted);
    }

    .contact-settings-input-wrapper {
      position: relative;
      display: flex;
      align-items: center;
    }

    .contact-settings-input {
      width: 100%;
      padding: 0.75rem 1rem;
      font-size: ${t.fs1};
      ${t.fontInherit}
      border: 2px solid var(--color-border-strong);
      border-radius: 8px;
      background: ${t.bgElevated};
      color: ${t.textPrimary};
      transition: all ${DURATION.FAST}ms;
    }

    .contact-settings-input:focus {
      outline: none;
      border-color: var(--persona-text);
      box-shadow: ${t.focusRingShadow};
    }

    .contact-settings-input::placeholder {
      color: var(--color-text-muted);
    }

    .contact-settings-verified {
      position: absolute;
      right: 0.75rem;
      display: flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.25rem 0.5rem;
      background: ${t.fernTint10};
      border-radius: 999px;
      font-size: ${t.fs075};
      font-weight: 500;
      color: var(--persona-text);
    }

    .contact-settings-verified svg {
      width: 12px;
      height: 12px;
    }

    .contact-settings-verify-btn {
      margin-top: 0.5rem;
      padding: 0.5rem 1rem;
      ${t.fontInherit}
      font-size: ${t.fs0875};
      font-weight: 500;
      background: transparent;
      border: 2px solid var(--persona-text);
      border-radius: 8px;
      color: var(--persona-text);
      cursor: pointer;
      transition: all ${t.dur200} ${t.easeSpring};
    }

    .contact-settings-verify-btn:hover {
      background: ${t.fernTint10};
    }

    .contact-settings-verify-btn:focus {
      outline: ${t.fernFocusOutline};
      outline-offset: 2px;
    }

    .contact-settings-verify-btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    .contact-settings-verification {
      margin-top: 0.75rem;
      padding: 1rem;
      background: ${t.fernTint05};
      border-radius: 8px;
      border: 1px solid ${t.fernBorder15};
    }

    .contact-settings-verification-text {
      font-size: ${t.fs0875};
      color: var(--color-text-secondary);
      margin: 0 0 0.75rem;
    }

    .contact-settings-code-input {
      width: 100%;
      padding: 0.75rem 1rem;
      font-family: var(--font-mono, monospace);
      font-size: ${t.fs125};
      font-weight: 600;
      letter-spacing: 0.3em;
      text-align: center;
      border: 2px solid var(--color-border-strong);
      border-radius: 8px;
      background: ${t.bgElevated};
    }

    .contact-settings-code-input:focus {
      outline: none;
      border-color: var(--persona-text);
      box-shadow: ${t.focusRingShadow};
    }`;
}

export function getContactSettingsBaseStyles(t: ContactSettingsCssTokens): string {
  return `${getModalHeaderStyles(t)}${getFormAndVerificationStyles(t)}`;
}
