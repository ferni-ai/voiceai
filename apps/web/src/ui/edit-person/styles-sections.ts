/**
 * Edit Person Relationship Selector, Danger Zone, Footer & Media Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module ui/edit-person/styles-sections
 */

import { DURATION } from '../../config/animation-constants.js';
import type { EditPersonCssTokens } from './types.js';

function relationshipStyles(t: EditPersonCssTokens): string {
  return `

    /* =========================================================================
       RELATIONSHIP SELECTOR
       ========================================================================= */
    
    .ep-relationships {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: var(--space-2, 0.5rem);
    }

    .ep-relationship {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-1, 0.25rem);
      padding: var(--space-2-5, 0.625rem) var(--space-2, 0.5rem);
      border: 1px solid ${t.border12};
      border-radius: var(--radius-lg, 1rem);
      background: transparent;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .ep-relationship:hover {
      border-color: ${t.textMutedHover};
    }

    .ep-relationship.selected {
      border-color: ${t.personaPrimary};
      background: ${t.personaTint};
    }

    .ep-relationship-icon {
      color: ${t.textMuted};
    }

    .ep-relationship.selected .ep-relationship-icon {
      color: var(--color-accent-text);
    }

    .ep-relationship-icon svg {
      width: 18px;
      height: 18px;
    }

    .ep-relationship-label {
      font-size: var(--text-xxs, 0.625rem);
      font-weight: 500;
      color: ${t.textMuted};
    }

    .ep-relationship.selected .ep-relationship-label {
      color: var(--color-accent-text);
      font-weight: 600;
    }`;
}

function dangerZoneStyles(t: EditPersonCssTokens): string {
  return `

    /* =========================================================================
       DELETE SECTION
       ========================================================================= */
    
    .ep-danger-zone {
      margin-top: var(--space-6, 1.5rem);
      padding-top: var(--space-5, 1.25rem);
      border-top: 1px solid ${t.border08};
    }

    .ep-danger-btn {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-2, 0.5rem);
      width: 100%;
      padding: var(--space-2-5, 0.625rem);
      border: 1px solid var(--color-semantic-error-glow);
      border-radius: var(--radius-lg, 1rem);
      background: transparent;
      color: ${t.errorColor};
      font-size: var(--text-sm, 0.875rem);
      font-weight: 500;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .ep-danger-btn:hover {
      background: var(--color-semantic-error-tint);
      border-color: ${t.errorColor};
    }

    .ep-danger-btn svg {
      width: 16px;
      height: 16px;
    }

    /* Delete confirmation */
    .ep-delete-confirm {
      padding: var(--space-4, 1rem);
      background: var(--color-semantic-error-tint);
      border: 1px solid var(--color-semantic-error-glow);
      border-radius: var(--radius-lg, 1rem);
      margin-top: var(--space-3, 0.75rem);
    }

    .ep-delete-confirm-title {
      display: flex;
      align-items: center;
      gap: var(--space-2, 0.5rem);
      font-weight: 600;
      font-size: var(--text-sm, 0.875rem);
      color: ${t.errorColor};
      margin-bottom: var(--space-2, 0.5rem);
    }

    .ep-delete-confirm-text {
      font-size: var(--text-sm, 0.875rem);
      color: ${t.textSecondary};
      margin-bottom: var(--space-3, 0.75rem);
      line-height: 1.5;
    }

    .ep-delete-confirm-actions {
      display: flex;
      gap: var(--space-2, 0.5rem);
    }

    .ep-delete-confirm-btn {
      flex: 1;
      padding: var(--space-2, 0.5rem);
      border-radius: var(--radius-md, 0.5rem);
      font-size: var(--text-sm, 0.875rem);
      font-weight: 500;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .ep-delete-confirm-cancel {
      background: transparent;
      border: 1px solid ${t.border15};
      color: ${t.textSecondary};
    }

    .ep-delete-confirm-delete {
      background: ${t.errorColor};
      border: 1px solid ${t.errorColor};
      color: white;
    }

    .ep-delete-confirm-delete:hover {
      background: ${t.errorHoverBg};
    }`;
}

function footerAndMediaStyles(t: EditPersonCssTokens): string {
  return `

    /* =========================================================================
       FOOTER
       ========================================================================= */
    
    .ep-footer {
      padding: var(--space-4, 1rem) var(--space-6, 1.5rem);
      border-top: 1px solid ${t.border08};
      display: flex;
      gap: var(--space-3, 0.75rem);
    }

    .ep-btn {
      flex: 1;
      padding: var(--space-3, 0.75rem) var(--space-4, 1rem);
      border-radius: var(--radius-lg, 1rem);
      font-size: var(--text-sm, 0.875rem);
      font-weight: 600;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .ep-btn-secondary {
      background: var(--tonal-surface-2);
      border: none;
      color: ${t.textSecondary};
    }

    .ep-btn-secondary:hover {
      background: var(--tonal-surface-3);
    }

    .ep-btn-secondary:active {
      background: var(--tonal-surface-active);
    }

    .ep-btn-primary {
      background: ${t.personaPrimary};
      border: 1px solid ${t.personaPrimary};
      color: white;
    }

    .ep-btn-primary:hover {
      background: ${t.personaSecondary};
      border-color: ${t.personaSecondary};
    }

    .ep-btn-primary:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }

    /* =========================================================================
       RESPONSIVE
       ========================================================================= */
    
    @media (max-width: 480px) {
      .edit-person-modal {
        width: 100%;
        max-width: none;
        max-height: 95vh;
        border-radius: var(--radius-xl, 1.25rem) var(--radius-xl, 1.25rem) 0 0;
        margin-top: auto;
      }

      .ep-relationships {
        grid-template-columns: repeat(2, 1fr);
      }
    }

    /* =========================================================================
       REDUCED MOTION
       ========================================================================= */
    
    @media (prefers-reduced-motion: reduce) {
      .edit-person-overlay,
      .edit-person-modal,
      .ep-tab,
      .ep-relationship,
      .ep-btn,
      .ep-close {
        transition: none;
      }
    }
  `;
}

export function getEditPersonSectionStyles(tokens: EditPersonCssTokens): string {
  return relationshipStyles(tokens) + dangerZoneStyles(tokens) + footerAndMediaStyles(tokens);
}
