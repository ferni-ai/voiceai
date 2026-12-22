/**
 * Edit Person Shell, Header, Tabs & Input Field Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module ui/edit-person/styles-shell
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { EditPersonCssTokens } from './types.js';

function shellLayoutStyles(t: EditPersonCssTokens): string {
  return `
    /* =========================================================================
       EDIT PERSON - Edit Details
       ========================================================================= */
    
    .edit-person-overlay {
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

    .edit-person-overlay.open {
      opacity: 1;
      pointer-events: auto;
    }

    .edit-person-backdrop {
      position: absolute;
      inset: 0;
      background: ${t.backdropBg};
    }

    .edit-person-modal {
      position: relative;
      width: 94%;
      max-width: clamp(350px, 90vw, 500px);
      max-height: 90vh;
      background: ${t.modalBg};
      border: 1px solid ${t.modalBorder};
      border-radius: var(--radius-xl, 20px);
      box-shadow: ${t.modalShadow};
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transform: scale(0.96) translateY(8px);
      transition: transform ${DURATION.NORMAL}ms ${EASING.SPRING};
    }

    .edit-person-overlay.open .edit-person-modal {
      transform: scale(1) translateY(0);
    }

    /* =========================================================================
       HEADER
       ========================================================================= */
    
    .ep-header {
      padding: var(--space-5, 1.25rem) var(--space-6, 1.5rem) var(--space-4, 1rem);
      border-bottom: 1px solid ${t.border08};
    }

    .ep-header-row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
    }

    .ep-eyebrow {
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--color-accent-text);
      margin-bottom: var(--space-1, 0.25rem);
    }

    .ep-title {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-xl, 1.25rem);
      font-weight: 700;
      color: ${t.textPrimary};
      margin: 0;
      line-height: 1.2;
    }

    .ep-close {
      width: var(--space-10, 2.5rem);
      height: var(--space-10, 2.5rem);
      border: none;
      background: transparent;
      border-radius: var(--radius-full, 50%);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: ${t.textMuted};
      transition: background ${DURATION.FAST}ms, color ${DURATION.FAST}ms;
      margin: calc(-1 * var(--space-2, 0.5rem)) calc(-1 * var(--space-2, 0.5rem)) 0 0;
    }

    .ep-close:hover {
      background: ${t.bgTertiary06};
      color: ${t.textPrimary};
    }

    /* =========================================================================
       TABS
       ========================================================================= */
    
    .ep-tabs {
      display: flex;
      gap: var(--space-1, 0.25rem);
      padding: var(--space-3, 0.75rem) var(--space-6, 1.5rem);
      border-bottom: 1px solid ${t.border06};
    }

    .ep-tab {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-1-5, 0.375rem);
      padding: var(--space-2, 0.5rem) var(--space-3, 0.75rem);
      border: none;
      background: transparent;
      border-radius: var(--radius-lg, 1rem);
      font-size: var(--text-xs, 0.75rem);
      font-weight: 500;
      color: ${t.textMuted};
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .ep-tab:hover {
      background: ${t.bgTertiary04};
      color: ${t.textSecondary};
    }

    .ep-tab.active {
      background: ${t.personaPrimary};
      color: white;
    }

    .ep-tab svg {
      width: 14px;
      height: 14px;
    }`;
}

function shellInputStyles(t: EditPersonCssTokens): string {
  return `

    /* =========================================================================
       CONTENT
       ========================================================================= */
    
    .ep-content {
      flex: 1;
      overflow-y: auto;
      padding: var(--space-5, 1.25rem) var(--space-6, 1.5rem);
    }

    .ep-section {
      margin-bottom: var(--space-5, 1.25rem);
    }

    .ep-section:last-child {
      margin-bottom: 0;
    }

    .ep-label {
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      letter-spacing: 0.03em;
      color: ${t.textMuted};
      margin-bottom: var(--space-2, 0.5rem);
      display: block;
    }

    .ep-hint {
      font-size: var(--text-xs, 0.75rem);
      color: ${t.textMuted};
      margin-top: var(--space-1, 0.25rem);
    }

    /* =========================================================================
       INPUT FIELDS
       ========================================================================= */
    
    .ep-input {
      width: 100%;
      padding: var(--space-2-5, 0.625rem) var(--space-3, 0.75rem);
      border: 1px solid ${t.border12};
      border-radius: var(--radius-lg, 1rem);
      font-size: var(--text-sm, 0.875rem);
      background: ${t.bgElevated};
      color: ${t.textPrimary};
      outline: none;
      transition: border-color ${DURATION.FAST}ms, box-shadow ${DURATION.FAST}ms;
    }

    .ep-input:focus {
      border-color: ${t.personaPrimary};
      box-shadow: ${t.focusRingShadow};
    }

    .ep-input::placeholder {
      color: ${t.textMuted};
    }

    .ep-textarea {
      width: 100%;
      min-height: 80px;
      padding: var(--space-3, 0.75rem);
      border: 1px solid ${t.border12};
      border-radius: var(--radius-lg, 1rem);
      font-size: var(--text-sm, 0.875rem);
      ${t.textareaFontRule}
      background: ${t.bgElevated};
      color: ${t.textPrimary};
      outline: none;
      resize: vertical;
      transition: border-color ${DURATION.FAST}ms, box-shadow ${DURATION.FAST}ms;
    }

    .ep-textarea:focus {
      border-color: ${t.personaPrimary};
      box-shadow: ${t.focusRingShadow};
    }

    .ep-row {
      display: flex;
      gap: var(--space-3, 0.75rem);
    }

    .ep-field {
      flex: 1;
    }

    .ep-select {
      width: 100%;
      padding: var(--space-2-5, 0.625rem) var(--space-3, 0.75rem);
      border: 1px solid ${t.border12};
      border-radius: var(--radius-lg, 1rem);
      font-size: var(--text-sm, 0.875rem);
      background: ${t.bgElevated};
      color: ${t.textPrimary};
      outline: none;
      cursor: pointer;
      appearance: none;
      background-image: url("data:image/svg+xml,%3Csvg width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%2370605a' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E");
      background-repeat: no-repeat;
      background-position: right 12px center;
      padding-right: var(--space-10, 2.5rem);
    }`;
}

export function getEditPersonShellStyles(tokens: EditPersonCssTokens): string {
  return shellLayoutStyles(tokens) + shellInputStyles(tokens);
}
