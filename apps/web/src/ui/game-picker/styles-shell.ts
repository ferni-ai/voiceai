import { DURATION, EASING } from '../../config/animation-constants.js';
import { GAME_PICKER_CONNECT_STYLES } from '../game-picker-connect.js';
import type { GamePickerCssTokens } from './types.js';

function getGamePickerChromeStyles(t: GamePickerCssTokens): string {
  return `
      /* Game Picker Modal */
      .game-picker {
        position: fixed;
        inset: 0;
        z-index: var(--z-tooltip);
        display: flex;
        align-items: center;
        justify-content: center;
        opacity: 0;
        pointer-events: none;
        transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD};
      }
      
      .game-picker--visible {
        opacity: 1;
        pointer-events: auto;
      }
      
      .game-picker__backdrop {
        position: absolute;
        inset: 0;
        background: var(--color-utility-backdrop);
      }

      .game-picker__content {
        position: relative;
        width: 90%;
        max-width: clamp(350px, 90vw, 500px);
        max-height: 85vh;
        background: ${t.cBgElevated};
        border: 1px solid ${t.cBorderSubtle};
        border-radius: var(--radius-xl, 20px);
        box-shadow: ${t.shadowModal};
        overflow: hidden;
        display: flex;
        flex-direction: column;
        transform: scale(0.95) translateY(10px);
        transition: transform ${DURATION.SLOW}ms ${EASING.SPRING};
      }
      
      .game-picker--visible .game-picker__content {
        transform: scale(1) translateY(0);
      }
      
      /* Header */
      .game-picker__header {
        padding: var(--space-6, 24px);
        padding-bottom: var(--space-4, 16px);
        text-align: center;
        position: relative;
      }
      
      .game-picker__eyebrow {
        display: block;
        font-size: ${t.fs11};
        font-weight: 600;
        letter-spacing: 0.1em;
        text-transform: uppercase;
        color: var(--color-text-secondary);
        margin-bottom: var(--space-2, 8px);
      }
      
      .game-picker__title {
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: ${t.fs28};
        font-weight: 700;
        color: ${t.cTextPrimary};
        margin: 0 0 var(--space-1, 4px);
      }
      
      .game-picker__subtitle {
        font-size: ${t.fs15};
        color: ${t.cTextSecondary};
        margin: 0;
      }
      
      .game-picker__close {
        position: absolute;
        top: var(--space-4, 16px);
        right: var(--space-4, 16px);
        width: 36px;
        height: 36px;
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
      
      .game-picker__close:hover {
        background: var(--color-background-tertiary);
        color: ${t.cTextPrimary};
      }
`;
}

function getGamePickerTabsStyles(t: GamePickerCssTokens): string {
  return `      
      /* Category Tabs */
      .game-picker__tabs {
        display: flex;
        gap: var(--space-2, 8px);
        padding: 0 var(--space-4, 16px);
        margin-bottom: var(--space-3, 12px);
        border-bottom: 1px solid ${t.cBorder};
        padding-bottom: var(--space-3, 12px);
        container-type: inline-size; overflow-x: auto; scrollbar-width: none; flex-shrink: 0;
      }
      
      .game-picker__tab {
        display: flex; flex-shrink: 0; white-space: nowrap;
        align-items: center;
        gap: var(--space-2, 8px);
        padding: var(--space-2, 8px) var(--space-4, 16px);
        background: transparent;
        border: 1px solid transparent;
        border-radius: var(--radius-full, 50px);
        font-size: ${t.fs13};
        font-weight: 500;
        color: ${t.cTextSecondary};
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }
      
      .game-picker__tab svg { width: 16px; height: 16px; }
      @container (max-width: 400px) { .game-picker__tab { flex: 1 0 auto; flex-direction: column; gap: 2px; padding: 6px 8px; border-radius: var(--radius-lg, 12px); font-size: ${t.fs12}; } }
      
      .game-picker__tab:hover {
        background: var(--color-background-secondary);
        color: ${t.cTextPrimary};
      }
      
      .game-picker__tab--active {
        background: ${t.cPersonaPrimary};
        color: white;
        border-color: ${t.cPersonaPrimary};
      }
      
      .game-picker__tab--active:hover {
        background: ${t.cPersonaPrimary};
        color: white;
      }
      
      ${GAME_PICKER_CONNECT_STYLES}

      /* Games List */
      .game-picker__games {
        flex: 1;
        overflow-y: auto;
        padding: 0 var(--space-4, 16px);
      }
      
      .game-picker__section {
        display: none;
        flex-direction: column;
        gap: var(--space-3, 12px);
      }
      
      .game-picker__section--active {
        display: flex;
      }
      
      .game-picker__reflection-notice {
        background: linear-gradient(135deg, var(--color-background-secondary), ${t.cReflectTint});
        border-radius: var(--radius-lg, 12px);
        padding: var(--space-4, 16px);
        margin-bottom: var(--space-3, 12px);
        text-align: center;
        border: 1px solid ${t.cReflectBorder};
      }

      .game-picker__reflection-notice p {
        margin: 0;
        font-size: ${t.fs14};
        color: ${t.cTextSecondary};
      }
`;
}

export function getGamePickerShellStyles(t: GamePickerCssTokens): string {
  return getGamePickerChromeStyles(t) + getGamePickerTabsStyles(t);
}
