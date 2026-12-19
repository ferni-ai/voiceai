/**
 * Household Manager Modal & Members Styles
 *
 * Verbatim CSS extracted from household-manager.ui.ts with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module household-manager/styles-modal
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { HouseholdCssTokens } from './types.js';

function part1(t: HouseholdCssTokens, eyebrowCss: string): string {
  return `
  .household-modal-overlay {
    position: fixed;
    inset: 0;
    z-index: var(--z-tooltip);
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--duration-normal, ${DURATION.NORMAL}ms) ${EASING.STANDARD};
  }
  
  .household-modal-overlay.visible {
    opacity: 1;
    pointer-events: auto;
  }
  
  .household-modal-backdrop {
    position: absolute;
    inset: 0;
    background: ${t.backdropBg};
  }

  .household-modal {
    position: relative;
    width: 90%;
    max-width: clamp(336px, 90vw, 480px);
    max-height: 85vh;
    background: ${t.bgElevatedUpper};
    border: 1px solid ${t.borderSubtleModal};
    border-radius: var(--radius-xl, 20px);
    box-shadow: ${t.shadowModal};
    overflow: hidden;
    transform: scale(0.95);
    transition: transform var(--duration-slow, ${DURATION.SLOW}ms) ${EASING.SPRING};
  }
  
  .household-modal-overlay.visible .household-modal {
    transform: scale(1);
  }
  
${eyebrowCss}
  
  .household-modal__title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fsTitleLg};
    font-weight: 700;
    color: ${t.textPrimary};
    margin: 0;
  }
  
  .household-modal__subtitle {
    font-size: ${t.fsSub};
    color: ${t.textSecondary};
    margin-top: var(--space-1, 4px);
  }
  
  .household-modal__close {
    position: absolute;
    top: var(--space-4, 16px);
    right: var(--space-4, 16px);
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: none;
    background: ${t.bgSubtleMid};
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: ${t.textSecondary};
    transition: all var(--duration-fast, ${DURATION.FAST}ms) ${EASING.STANDARD};
  }
  
  .household-modal__close:hover {
    background: ${t.bgHoverMid};
    color: ${t.textPrimary};
  }
  
  .household-modal__content {
    padding: var(--space-4, 16px) var(--space-6, 24px);
    max-height: 50vh;
    overflow-y: auto;
  }
  
  .household-modal__section {
    margin-bottom: var(--space-6, 24px);
  }
  
  .household-modal__section:last-child {
    margin-bottom: 0;
  }
  
  .household-modal__section-title {
    font-size: ${t.fsSm};
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: ${t.textMuted};
    margin-bottom: var(--space-3, 12px);
  }
`;
}

function part2(t: HouseholdCssTokens): string {
  return `  
  /* Members List */
  .household-members {
    display: flex;
    flex-direction: column;
    gap: var(--space-2, 8px);
  }
  
  .household-member {
    display: flex;
    align-items: center;
    gap: var(--space-3, 12px);
    padding: var(--space-3, 12px);
    background: ${t.bgSubtleLow};
    border-radius: var(--radius-lg, 12px);
    border: 1px solid transparent;
    transition: all var(--duration-fast, ${DURATION.FAST}ms) ${EASING.STANDARD};
  }
  
  .household-member:hover {
    background: ${t.bgHoverLow};
    border-color: ${t.borderSubtleLow};
  }
  
  .household-member__avatar {
    width: 44px;
    height: 44px;
    border-radius: 50%;
    background: linear-gradient(135deg, ${t.personaPrimary} 0%, ${t.personaSecondary} 100%);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: ${t.fsLg};
    font-weight: 600;
    color: white;
    flex-shrink: 0;
  }
  
  .household-member__info {
    flex: 1;
    min-width: 0;
  }
  
  .household-member__name {
    font-weight: 600;
    font-size: ${t.fsMd};
    color: ${t.textPrimary};
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  
  .household-member__meta {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    font-size: ${t.fsSm};
    color: ${t.textSecondary};
  }
  
  .household-member__role {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 2px 8px;
    background: ${t.bgElevatedLower};
    border-radius: var(--radius-full, 9999px);
    font-size: ${t.fsXs};
    font-weight: 500;
    color: ${t.textSecondary};
  }
  
  .household-member__role svg {
    width: 12px;
    height: 12px;
    opacity: 0.8;
  }
  
  .household-member__actions {
    display: flex;
    gap: var(--space-2, 8px);
  }
  
  .household-member__btn {
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: none;
    background: transparent;
    color: ${t.textMuted};
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    transition: all var(--duration-fast, ${DURATION.FAST}ms) ${EASING.STANDARD};
  }
  
  .household-member__btn:hover {
    background: ${t.bgHoverMid};
    color: ${t.textPrimary};
  }
  
  .household-member__btn--danger:hover {
    background: ${t.semanticErrorGlow};
    color: ${t.semanticError};
  }
  
`;
}

export function getHouseholdModalStyles(t: HouseholdCssTokens, eyebrowCss: string): string {
  return part1(t, eyebrowCss) + part2(t);
}
