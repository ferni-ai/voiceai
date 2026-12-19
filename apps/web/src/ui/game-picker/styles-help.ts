import { DURATION, EASING } from '../../config/animation-constants.js';
import type { GamePickerCssTokens } from './types.js';

function getHelpModalShellStyles(t: GamePickerCssTokens): string {
  return `      
      /* Help Modal */
      .game-help-modal {
        position: fixed;
        inset: 0;
        z-index: var(--z-tooltip);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      
      .game-help-modal__backdrop {
        position: absolute;
        inset: 0;
        background: var(--color-utility-backdrop);
      }
      
      .game-help-modal__content {
        position: relative;
        width: 90%;
        max-width: clamp(336px, 90vw, 480px);
        max-height: 80vh;
        overflow-y: auto;
        background: ${t.cBgElevatedAlt};
        border-radius: var(--radius-2xl, 24px);
        padding: var(--space-6, 24px);
        box-shadow: var(--shadow-2xl);
      }
      
      .game-help-modal__close {
        position: absolute;
        top: var(--space-4, 16px);
        right: var(--space-4, 16px);
        width: 32px;
        height: 32px;
        border: none;
        background: var(--color-background-secondary);
        border-radius: var(--radius-full, 50%);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        color: ${t.cTextSecondary};
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }
      
      .game-help-modal__close:hover {
        background: var(--color-background-tertiary);
        color: ${t.cTextPrimary};
      }
      
      .game-help-modal__title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: ${t.fs24};
        margin: 0 0 var(--space-4, 16px);
        color: ${t.cTextPrimary};
        display: flex;
        align-items: center;
        gap: var(--space-3, 12px);
      }
      
      .game-help-modal__icon {
        color: var(--color-text-secondary);
      }
      
      .game-help-modal__icon svg {
        width: 28px;
        height: 28px;
      }
`;
}

function getHelpModalBodyStyles(t: GamePickerCssTokens): string {
  return `      
      .game-help-category {
        font-size: ${t.fs14};
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.05em;
        color: ${t.cTextMuted};
        margin: var(--space-5, 20px) 0 var(--space-3, 12px);
        padding-top: var(--space-3, 12px);
        border-top: 1px solid ${t.cBorder};
      }

      .game-help-category:first-of-type {
        margin-top: 0;
        padding-top: 0;
        border-top: none;
      }

      .game-help-section {
        margin-bottom: var(--space-4, 16px);
        padding-bottom: var(--space-4, 16px);
        border-bottom: 1px solid ${t.cBorder};
      }
      
      .game-help-section:last-of-type {
        border-bottom: none;
      }
      
      .game-help-section h3 {
        font-size: ${t.fs16};
        font-weight: 600;
        margin: 0 0 var(--space-2, 8px);
        color: ${t.cTextPrimary};
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
      }
      
      .game-help-section__icon {
        color: var(--color-text-secondary);
        display: flex;
        align-items: center;
      }
      
      .game-help-section__icon svg {
        width: 18px;
        height: 18px;
      }
      
      .game-help-section p {
        font-size: ${t.fs14};
        color: ${t.cTextSecondary};
        margin: 0 0 var(--space-2, 8px);
        line-height: 1.5;
      }
      
      .game-help-section ul {
        margin: 0;
        padding-left: var(--space-5, 20px);
        font-size: ${t.fs13};
        color: ${t.cTextMuted};
      }
      
      .game-help-section li {
        margin-bottom: var(--space-1, 4px);
      }
      
      .game-help-tip {
        background: var(--color-background-secondary);
        padding: var(--space-4, 16px);
        border-radius: var(--radius-lg, 12px);
        font-size: ${t.fs14};
        color: ${t.cTextSecondary};
        display: flex;
        align-items: flex-start;
        gap: var(--space-3, 12px);
      }
      
      .game-help-tip__icon {
        color: var(--color-text-secondary);
        flex-shrink: 0;
        display: flex;
      }
      
      .game-help-tip__icon svg {
        width: 20px;
        height: 20px;
      }
    `;
}

export function getGamePickerHelpStyles(t: GamePickerCssTokens): string {
  return getHelpModalShellStyles(t) + getHelpModalBodyStyles(t);
}
