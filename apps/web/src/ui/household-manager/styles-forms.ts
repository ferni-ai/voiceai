/**
 * Household Manager Empty State, Forms & Settings Styles
 *
 * Verbatim CSS extracted from household-manager.ui.ts with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module household-manager/styles-forms
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { HouseholdCssTokens } from './types.js';

function part1(t: HouseholdCssTokens): string {
  return `  /* Empty State */
  .household-empty {
    text-align: center;
    padding: var(--space-8, 32px) var(--space-4, 16px);
    color: ${t.textSecondary};
  }
  
  .household-empty__icon {
    width: 64px;
    height: 64px;
    margin: 0 auto var(--space-4, 16px);
    color: var(--persona-text);
    opacity: 0.6;
  }
  
  .household-empty__icon svg {
    width: 100%;
    height: 100%;
  }
  
  .household-empty__title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fsLg};
    font-weight: 600;
    color: ${t.textPrimary};
    margin-bottom: var(--space-2, 8px);
  }
  
  .household-empty__text {
    font-size: ${t.fsMd};
    line-height: 1.5;
    margin-bottom: var(--space-5, 20px);
    max-width: min(280px, 100%);
    margin-left: auto;
    margin-right: auto;
  }
  
  /* Create Household Form */
  .household-create-form {
    text-align: center;
    padding: var(--space-4, 16px);
  }
  
  .household-create-form__title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fsTitleSm};
    font-weight: 600;
    color: ${t.textPrimary};
    margin-bottom: var(--space-2, 8px);
  }
  
  .household-create-form__subtitle {
    font-size: ${t.fsSub};
    color: ${t.textSecondary};
    margin-bottom: var(--space-5, 20px);
  }
  
  .household-create-form__input-group {
    margin-bottom: var(--space-4, 16px);
  }
  
  .household-create-form__label {
    display: block;
    font-size: ${t.fsSm};
    font-weight: 500;
    color: ${t.textSecondary};
    margin-bottom: var(--space-2, 8px);
    text-align: left;
  }
  
  .household-create-form__input {
    width: 100%;
    padding: var(--space-3, 12px) var(--space-4, 16px);
    border: 1px solid ${t.borderMedium};
    border-radius: var(--radius-lg, 12px);
    font-size: ${t.fsInput};
    background: ${t.bgElevatedLower};
    color: ${t.textPrimary};
    transition: all var(--duration-fast, ${DURATION.FAST}ms) ${EASING.STANDARD};
  }
  
  .household-create-form__input:focus {
    outline: none;
    border-color: ${t.personaPrimary};
    box-shadow: ${t.shadowFocusCreate};
  }
  
  .household-create-form__input::placeholder {
    color: ${t.textMuted};
  }
  
  .household-create-form__actions {
`;
}

function part2(t: HouseholdCssTokens): string {
  return `    display: flex;
    gap: var(--space-3, 12px);
    margin-top: var(--space-5, 20px);
  }
  
  /* Add Member Form */
  .household-add-form {
    display: flex;
    flex-direction: column;
    gap: var(--space-3, 12px);
    padding: var(--space-4, 16px);
    background: ${t.bgSubtleLow};
    border-radius: var(--radius-lg, 12px);
  }
  
  .household-add-form__row {
    display: flex;
    gap: var(--space-2, 8px);
  }
  
  .household-add-form__input {
    flex: 1;
    padding: var(--space-3, 12px);
    border: 1px solid ${t.borderSubtleMid};
    border-radius: var(--radius-md, 8px);
    font-size: ${t.fsMd};
    background: ${t.bgElevatedLower};
    color: ${t.textPrimary};
    transition: all var(--duration-fast, ${DURATION.FAST}ms) ${EASING.STANDARD};
  }
  
  .household-add-form__input:focus {
    outline: none;
    border-color: ${t.personaPrimary};
    box-shadow: ${t.shadowFocusAdd};
  }
  
  .household-add-form__input::placeholder {
    color: ${t.textMuted};
  }
  
  .household-add-form__select {
    padding: var(--space-3, 12px);
    border: 1px solid ${t.borderSubtleMid};
    border-radius: var(--radius-md, 8px);
    font-size: ${t.fsMd};
    background: ${t.bgElevatedLower};
    color: ${t.textPrimary};
    min-width: min(100px, 100%);
    cursor: pointer;
  }
  
  .household-add-form__hint {
    font-size: ${t.fsHint};
    color: ${t.textMuted};
    margin: 0;
  }
  
  /* Settings */
  .household-settings {
    display: flex;
    flex-direction: column;
    gap: var(--space-3, 12px);
  }
  
  .household-setting {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: var(--space-3, 12px);
    background: ${t.bgSubtleLow};
    border-radius: var(--radius-lg, 12px);
  }
  
  .household-setting__info {
    flex: 1;
    padding-right: var(--space-3, 12px);
  }
  
  .household-setting__label {
    font-weight: 500;
    font-size: ${t.fsMd};
    color: ${t.textPrimary};
  }
  
  .household-setting__description {
    font-size: ${t.fsSm};
    color: ${t.textSecondary};
    margin-top: 2px;
  }
  
`;
}

export function getHouseholdFormStyles(t: HouseholdCssTokens): string {
  return part1(t) + part2(t);
}
