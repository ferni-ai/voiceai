import { DURATION, EASING } from '../../config/animation-constants.js';
import type { GamePickerCssTokens } from './types.js';

function getGameCardItemStyles(t: GamePickerCssTokens): string {
  return `      
      /* Game Card */
      .game-card {
        display: flex;
        align-items: center;
        gap: var(--space-4, 16px);
        padding: var(--space-4, 16px);
        background: var(--color-background-secondary);
        border: 2px solid transparent;
        border-radius: var(--radius-xl, 16px);
        cursor: pointer;
        text-align: left;
        transition: all ${DURATION.NORMAL}ms ${EASING.STANDARD};
        animation: game-card-in ${DURATION.SLOW}ms ${EASING.SPRING} backwards;
      }
      
      @keyframes game-card-in {
        from {
          opacity: 0;
          transform: translateY(10px);
        }
      }
      
      .game-card:hover {
        background: var(--color-background-tertiary);
        border-color: var(--color-text-secondary);
        transform: translateX(4px);
      }
      
      .game-card:active {
        transform: scale(0.98);
      }
      
      .game-card--loading {
        opacity: 0.6;
        pointer-events: none;
      }
      
      .game-card__icon {
        width: 48px;
        height: 48px;
        background: var(--color-background-elevated, white);
        border-radius: var(--radius-lg, 12px);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        color: var(--color-text-secondary);
      }
      
      .game-card__icon svg {
        width: 24px;
        height: 24px;
      }
      
      .game-card__info {
        flex: 1;
        min-width: 0;
      }
      
      .game-card__name {
        display: flex;
        align-items: center;
        gap: var(--space-2, 8px);
        flex-wrap: wrap;
        font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
        font-size: ${t.fs16};
        font-weight: 600;
        color: ${t.cTextPrimary};
        margin: 0 0 var(--space-1, 4px);
      }
      
      .game-card__description {
        font-size: ${t.fs13};
        color: ${t.cTextSecondary};
        margin: 0 0 var(--space-2, 8px);
        line-height: 1.4;
      }
      
      .game-card__meta {
        display: flex;
        gap: var(--space-3, 12px);
        font-size: ${t.fs11};
        font-weight: 500;
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      
      .game-card__difficulty {
        font-weight: 600;
      }
      
      .game-card__duration {
        color: ${t.cTextMuted};
      }
      
      .game-card__arrow {
        color: ${t.cTextMuted};
        transition: transform ${DURATION.FAST}ms ${EASING.STANDARD};
      }
      
      .game-card:hover .game-card__arrow {
        transform: translateX(4px);
        color: var(--color-text-secondary);
      }
`;
}

function getGamePickerFooterStyles(t: GamePickerCssTokens): string {
  return `      
      /* Footer */
      .game-picker__footer {
        padding: var(--space-4, 16px) var(--space-6, 24px);
        text-align: center;
        border-top: 1px solid ${t.cBorder};
      }
      
      .game-picker__footer p {
        font-size: ${t.fs13};
        color: ${t.cTextMuted};
        margin: 0;
      }
      
      /* Help button */
      .game-picker__help-btn {
        display: inline-flex;
        align-items: center;
        gap: var(--space-2, 8px);
        margin-top: var(--space-2, 8px);
        padding: var(--space-2, 8px) var(--space-4, 16px);
        background: transparent;
        border: 1px solid ${t.cBorder};
        border-radius: var(--radius-full, 50px);
        font-size: ${t.fs13};
        color: ${t.cTextSecondary};
        cursor: pointer;
        transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
      }
      
      .game-picker__help-btn:hover {
        background: var(--color-background-secondary);
        color: var(--color-text-secondary);
        border-color: var(--color-text-secondary);
      }
`;
}

export function getGamePickerCardsStyles(t: GamePickerCssTokens): string {
  return getGameCardItemStyles(t) + getGamePickerFooterStyles(t);
}
