/**
 * Household Manager Toggle, Confirm, Buttons & Loading Styles
 *
 * Verbatim CSS extracted from household-manager.ui.ts with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module household-manager/styles-controls
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { HouseholdCssTokens } from './types.js';

function part1(t: HouseholdCssTokens): string {
  return `  /* Toggle Switch */
  .toggle-switch {
    position: relative;
    width: 48px;
    height: 28px;
    flex-shrink: 0;
  }
  
  .toggle-switch input {
    opacity: 0;
    width: 0;
    height: 0;
  }
  
  .toggle-switch__slider {
    position: absolute;
    cursor: pointer;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background-color: ${t.textMuted};
    transition: background-color var(--duration-normal, ${DURATION.NORMAL}ms) ${EASING.STANDARD};
    border-radius: 28px;
  }
  
  .toggle-switch__slider:before {
    position: absolute;
    content: "";
    height: 22px;
    width: 22px;
    left: 3px;
    bottom: 3px;
    background-color: white;
    transition: transform var(--duration-normal, ${DURATION.NORMAL}ms) ${EASING.SPRING};
    border-radius: 50%;
    box-shadow: ${t.shadowToggleThumb};
  }
  
  .toggle-switch input:checked + .toggle-switch__slider {
    background-color: ${t.personaPrimary};
  }
  
  .toggle-switch input:checked + .toggle-switch__slider:before {
    transform: translateX(20px);
  }
  
  .toggle-switch input:focus-visible + .toggle-switch__slider {
    box-shadow: ${t.shadowFocusToggle};
  }
  
  /* Confirmation Dialog */
  .household-confirm {
    text-align: center;
    padding: var(--space-4, 16px);
  }
  
  .household-confirm__icon {
    width: 48px;
    height: 48px;
    margin: 0 auto var(--space-4, 16px);
    color: ${t.semanticError};
    display: flex;
    align-items: center;
    justify-content: center;
  }
  
  .household-confirm__icon svg {
    width: 100%;
    height: 100%;
  }
  
  .household-confirm__title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fsLg};
    font-weight: 600;
    color: ${t.textPrimary};
    margin-bottom: var(--space-2, 8px);
  }
  
  .household-confirm__message {
    font-size: ${t.fsSub};
    color: ${t.textSecondary};
    margin-bottom: var(--space-5, 20px);
    line-height: 1.5;
  }
  
  .household-confirm__actions {
    display: flex;
    gap: var(--space-3, 12px);
    justify-content: center;
  }
  
  /* Footer */
  .household-modal__footer {
    padding: var(--space-4, 16px) var(--space-6, 24px);
    border-top: 1px solid ${t.borderSubtleLow};
    display: flex;
    justify-content: flex-end;
    gap: var(--space-3, 12px);
  }
  
`;
}

function part2(t: HouseholdCssTokens): string {
  return `  /* Buttons */
  .household-btn {
    padding: var(--space-3, 12px) var(--space-5, 20px);
    border-radius: var(--radius-full, 9999px);
    font-size: ${t.fsMd};
    font-weight: 500;
    cursor: pointer;
    transition: all var(--duration-fast, ${DURATION.FAST}ms) ${EASING.STANDARD};
    border: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2, 8px);
  }
  
  .household-btn--primary {
    background: ${t.personaPrimary};
    color: white;
  }
  
  .household-btn--primary:hover {
    background: ${t.personaSecondary};
    transform: translateY(-1px);
  }
  
  .household-btn--primary:active {
    transform: translateY(0);
  }
  
  .household-btn--secondary {
    background: ${t.bgSubtleMid};
    color: ${t.textPrimary};
  }
  
  .household-btn--secondary:hover {
    background: ${t.bgHoverMid};
  }
  
  .household-btn--danger {
    background: ${t.semanticError};
    color: white;
  }
  
  .household-btn--danger:hover {
    background: ${t.semanticErrorHover};
    filter: brightness(0.9);
    transform: translateY(-1px);
  }
  
  .household-btn--flex {
    flex: 1;
  }
  
  .household-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
    transform: none;
  }
  
  .household-btn svg {
    width: 18px;
    height: 18px;
  }
  
  /* Loading State */
  .household-loading {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-8, 32px);
  }
  
  .household-spinner {
    width: 32px;
    height: 32px;
    border: 3px solid ${t.borderSubtleLow};
    border-top-color: ${t.personaPrimary};
    border-radius: 50%;
    animation: household-spin ${t.durSpin} linear infinite;
  }
  
  @keyframes household-spin {
    to { transform: rotate(360deg); }
  }
  
  /* Reduced motion */
  @media (prefers-reduced-motion: reduce) {
    .household-modal-overlay,
    .household-modal,
    .household-member,
    .toggle-switch__slider,
    .toggle-switch__slider:before,
    .household-btn,
    .household-add-form__input,
    .household-create-form__input {
      transition: none;
    }
    .household-spinner {
      animation: none;
    }
  }
`;
}

export function getHouseholdControlStyles(t: HouseholdCssTokens): string {
  return part1(t) + part2(t);
}
