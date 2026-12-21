/**
 * Vibe Controller Header & Preset Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module vibe-controller/styles-header
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { VibeCssTokens } from './types.js';

function part1(t: VibeCssTokens): string {
  return `    .vibe-header__title {
      font-size: ${t.fs1};
      font-weight: 700;
      color: ${t.c3};
      margin: 0;
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    }

    .vibe-close {
      width: 36px;
      height: 36px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: none;
      border: none;
      border-radius: var(--radius-full, 9999px);
      color: ${t.c4};
      cursor: pointer;
      transition: background ${DURATION.FAST}ms, color ${DURATION.FAST}ms;
    }

    .vibe-close:hover,
    .vibe-close:focus-visible {
      background: ${t.c5};
      color: ${t.c3};
    }

    .vibe-close svg {
      width: 20px;
      height: 20px;
    }

    /* Body */
    .vibe-body {
      flex: 1;
      overflow-y: auto;
      padding: var(--space-lg, 24px);
    }

    /* Preset Grid */
    .vibe-presets {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: var(--space-sm, 12px);
      margin-bottom: var(--space-xl, 32px);
    }

    .vibe-preset {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-sm, 8px);
      padding: var(--space-md, 16px) var(--space-sm, 12px);
      background: ${t.c6};
      border: 2px solid transparent;
      border-radius: var(--radius-lg, 16px);
      cursor: pointer;
      transition: all ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }

    .vibe-preset:hover {
      background: ${t.c7};
      transform: translateY(-2px);
    }

    .vibe-preset:focus-visible {
      outline: 2px solid ${t.c8};
      outline-offset: 2px;
    }

    .vibe-preset--active {
      background: ${t.c9};
      border-color: ${t.c8};
    }

    .vibe-preset__icon {
      width: 48px;
      height: 48px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${t.c1};
      border-radius: var(--radius-full, 9999px);
      color: ${t.c10};
      transition: all ${DURATION.FAST}ms;
    }

    .vibe-preset--active .vibe-preset__icon {
      background: ${t.c8};
      color: white;
    }

    .vibe-preset__icon svg {
      width: 24px;
      height: 24px;
    }

    .vibe-preset__name {
      font-size: ${t.fs2};
      font-weight: 600;
      color: ${t.c3};
    }

    .vibe-preset__desc {
      font-size: ${t.fs3};
      color: ${t.c4};
      text-align: center;
      line-height: 1.4;
    }

    /* Section */
    .vibe-section {
      margin-bottom: var(--space-lg, 24px);
    }

    .vibe-section__header {
      display: flex;
      align-items: center;
      gap: var(--space-sm, 8px);
      margin-bottom: var(--space-md, 16px);
    }`;
}

function part2(t: VibeCssTokens): string {
  return `
    .vibe-section__icon {
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${t.c9};
      border-radius: var(--radius-md, 8px);
      color: var(--persona-text);
    }

    .vibe-section__icon svg {
      width: 18px;
      height: 18px;
    }

    .vibe-section__title {
      font-size: ${t.fs4};
      font-weight: 600;
      color: ${t.c3};
      margin: 0;
    }

    .vibe-section__status {
      margin-left: auto;
      font-size: ${t.fs3};
      color: ${t.c4};
    }

    .vibe-section__status--connected {
      color: ${t.c11};
    }

    /* Controls */
    .vibe-control {
      display: flex;
      align-items: center;
      gap: var(--space-md, 16px);
      padding: var(--space-md, 16px);
      background: ${t.c6};
      border-radius: var(--radius-md, 12px);
    }

    .vibe-control__label {
      font-size: ${t.fs5};
      font-weight: 500;
      color: ${t.c10};
      min-width: 80px;
    }

    .vibe-control__slider {
      flex: 1;
      height: 6px;
      background: ${t.c12};
      border-radius: var(--radius-full, 9999px);
      appearance: none;
      cursor: pointer;
    }

    .vibe-control__slider::-webkit-slider-thumb {
      appearance: none;
      width: 20px;
      height: 20px;
      background: ${t.c8};
      border-radius: var(--radius-full, 9999px);
      cursor: pointer;
      transition: transform ${DURATION.FAST}ms;
    }

    .vibe-control__slider::-webkit-slider-thumb:hover {
      transform: scale(1.15);
    }

    .vibe-control__value {
      font-size: ${t.fs5};
      font-weight: 600;
      color: ${t.c3};
      min-width: 50px;
      text-align: right;
    }

    /* Music Player */
    .vibe-music {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm, 12px);
    }

    .vibe-music__now-playing {
      display: flex;
      align-items: center;
      gap: var(--space-md, 16px);
      padding: var(--space-md, 16px);
      background: ${t.c6};
      border-radius: var(--radius-md, 12px);
    }

    .vibe-music__cover {
      width: 56px;
      height: 56px;
      background: ${t.c13};
      border-radius: var(--radius-md, 8px);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--persona-text);
    }

    .vibe-music__cover svg {
      width: 28px;
      height: 28px;
    }

    .vibe-music__info {
      flex: 1;
      min-width: 0;
    }`;
}

export function getVibeHeaderAndPresetStyles(t: VibeCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
