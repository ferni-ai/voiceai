/**
 * Easter Eggs UI — Verbatim runtime CSS and inline-style builders
 *
 * All design-value literals are passed in via EasterEggsCssTokens from the
 * facade so every runtime CSS string stays byte-for-byte identical while this
 * module holds zero hard-coded design values.
 *
 * @module easter-eggs/styles
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { EasterEggsCssTokens } from './types.js';

export function getMatrixCanvasCssText(): string {
  return `
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: var(--z-base);
    opacity: 0.15;
  `;
}

export function getPokedEyeSvgCssText(): string {
  return `
    width: 100%;
    height: 100%;
    position: absolute;
    inset: 0;
    opacity: 0;
    transform: scale(0.8);
    transition: opacity ${DURATION.NORMAL}ms ease, transform ${DURATION.NORMAL}ms ${EASING.SPRING};
  `;
}

export function getPokedEyeLidCssText(tokens: EasterEggsCssTokens): string {
  return `transform-origin: 50px 50px; transition: transform ${tokens.lidDuration} ease-out;`;
}

export function getPokedEyeContainerCssText(): string {
  return `
      position: absolute;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
    `;
}

export function getAchievementNotificationHtml(
  tokens: EasterEggsCssTokens,
  achievementName: string,
  achievementDesc: string
): string {
  return `
    <div class="achievement-icon" style="font-size: ${tokens.fs24}; font-weight: 600;">★</div>
    <div class="achievement-content">
      <div class="achievement-title">${achievementName}</div>
      <div class="achievement-desc">${achievementDesc}</div>
    </div>
  `;
}

export function getAchievementNotificationCssText(tokens: EasterEggsCssTokens): string {
  return `
    position: fixed;
    top: calc(env(safe-area-inset-top, 0px) + 4.5rem); /* below the status island, clear of the controls band */
    right: 1rem; max-width: calc(100vw - 2rem);
    background: linear-gradient(135deg, ${tokens.personaPrimary} 0%, ${tokens.personaSecondary} 100%);
    /* White, like every other persona-gradient surface. --persona-text is the
       persona colour for text on LIGHT backgrounds, so it painted this text the
       same green as the card and the white fallback never applied. */
    color: white;
    padding: 16px 20px;
    border-radius: 12px;
    display: flex;
    align-items: center;
    gap: 12px;
    box-shadow: ${tokens.achievementShadow};
    z-index: var(--z-notification);
    transform: translateX(120%);
    transition: transform ${DURATION.MODERATE}ms ${EASING.SPRING};
  `;
}

export function getAchievementIconCssText(tokens: EasterEggsCssTokens): string {
  return `font-size: ${tokens.fs28};`;
}

export function getAchievementTitleCssText(tokens: EasterEggsCssTokens): string {
  return `font-weight: 600; font-size: ${tokens.fs14};`;
}

export function getAchievementDescCssText(tokens: EasterEggsCssTokens): string {
  return `font-size: ${tokens.fs12}; opacity: 0.8;`;
}

export function getPettingStylesText(tokens: EasterEggsCssTokens): string {
  return `
      .being-petted {
        animation: petting-contentment ${tokens.pettingDuration} ease-in-out infinite;
      }
      @keyframes petting-contentment {
        0%, 100% { transform: scale(1.05) translateY(-3px); }
        50% { transform: scale(1.07) translateY(-5px); }
      }
    `;
}
