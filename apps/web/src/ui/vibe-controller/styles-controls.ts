/**
 * Vibe Controller Controls & Slider Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module vibe-controller/styles-controls
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { VibeCssTokens } from './types.js';

function part1(t: VibeCssTokens): string {
  return `
    .vibe-music__track {
      font-size: ${t.fs2};
      font-weight: 500;
      color: ${t.c3};
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .vibe-music__artist {
      font-size: ${t.fs6};
      color: ${t.c4};
    }

    .vibe-music__controls {
      display: flex;
      align-items: center;
      gap: var(--space-xs, 8px);
    }

    .vibe-music__btn {
      width: 40px;
      height: 40px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${t.c8};
      border: none;
      border-radius: var(--radius-full, 9999px);
      color: white;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .vibe-music__btn:hover {
      background: ${t.c14};
      transform: scale(1.05);
    }

    .vibe-music__btn--secondary {
      background: var(--tonal-surface-2);
      color: ${t.c10};
    }

    .vibe-music__btn--secondary:hover {
      background: var(--tonal-surface-3);
      color: ${t.c3};
    }

    .vibe-music__btn--secondary:active {
      background: var(--tonal-surface-active);
    }

    .vibe-music__btn svg {
      width: 18px;
      height: 18px;
    }

    /* Temperature Display */
    .vibe-temp {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-lg, 24px);
      padding: var(--space-lg, 24px);
      background: ${t.c6};
      border-radius: var(--radius-lg, 16px);
    }

    .vibe-temp__btn {
      width: 48px;
      height: 48px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${t.c1};
      border: 1px solid ${t.c15};
      border-radius: var(--radius-full, 9999px);
      color: ${t.c10};
      cursor: pointer;
      font-size: ${t.fs1};
      font-weight: 500;
      transition: all ${DURATION.FAST}ms;
    }

    .vibe-temp__btn:hover {
      background: ${t.c8};
      border-color: ${t.c8};
      color: white;
    }

    .vibe-temp__display {
      text-align: center;
    }

    .vibe-temp__value {
      font-size: ${t.fs7};
      font-weight: 300;
      color: ${t.c3};
      line-height: 1;
    }

    .vibe-temp__label {
      font-size: ${t.fs6};
      color: ${t.c4};
      margin-top: var(--space-xs, 4px);
    }

    /* Not Connected State */
    .vibe-not-connected {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      padding: var(--space-lg, 24px);
      background: ${t.c6};
      border-radius: var(--radius-md, 12px);
    }`;
}

function part2(t: VibeCssTokens): string {
  return `
    .vibe-not-connected__icon {
      width: 48px;
      height: 48px;
      margin-bottom: var(--space-sm, 12px);
      color: ${t.c16};
    }

    .vibe-not-connected__icon svg {
      width: 100%;
      height: 100%;
    }

    .vibe-not-connected__text {
      font-size: ${t.fs5};
      color: ${t.c4};
      margin-bottom: var(--space-md, 16px);
    }

    .vibe-not-connected__btn {
      padding: var(--space-sm, 10px) var(--space-lg, 20px);
      background: ${t.c8};
      border: none;
      border-radius: var(--radius-full, 9999px);
      color: white;
      font-size: ${t.fs5};
      font-weight: 500;
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .vibe-not-connected__btn:hover {
      background: ${t.c14};
      transform: translateY(-1px);
    }

    /* More Vibes Expandable */
    .vibe-more-toggle {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-sm, 8px);
      width: 100%;
      padding: var(--space-sm, 12px);
      background: none;
      border: 1px dashed ${t.c17};
      border-radius: var(--radius-md, 12px);
      color: ${t.c4};
      font-size: ${t.fs5};
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
      margin-bottom: var(--space-md, 16px);
    }

    .vibe-more-toggle:hover {
      background: ${t.c6};
      color: ${t.c3};
      border-color: ${t.c8};
    }

    .vibe-more-toggle svg {
      width: 16px;
      height: 16px;
      transition: transform ${DURATION.FAST}ms;
    }

    .vibe-more-toggle--expanded svg {
      transform: rotate(180deg);
    }

    .vibe-activity-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(100px, 1fr));
      gap: var(--space-sm, 10px);
      overflow: hidden;
      max-height: 0;
      opacity: 0;
      transition: max-height ${DURATION.SLOW}ms ${EASING.OUT_EXPO}, 
                  opacity ${DURATION.NORMAL}ms, 
                  margin ${DURATION.NORMAL}ms;
      margin-bottom: 0;
    }

    .vibe-activity-grid--visible {
      max-height: 500px;
      opacity: 1;
      margin-bottom: var(--space-lg, 24px);
    }

    .vibe-activity {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--space-xs, 6px);
      padding: var(--space-sm, 12px) var(--space-xs, 8px);
      background: ${t.c6};
      border: 2px solid transparent;
      border-radius: var(--radius-md, 12px);
      cursor: pointer;
      transition: all ${DURATION.NORMAL}ms;
    }

    .vibe-activity:hover {
      background: ${t.c7};
      transform: translateY(-1px);
    }

    .vibe-activity--active {
      background: ${t.c9};
      border-color: ${t.c8};
    }

    .vibe-activity__icon {
      width: 32px;
      height: 32px;
      display: flex;
      align-items: center;
      justify-content: center;
      color: ${t.c10};
    }

    .vibe-activity--active .vibe-activity__icon {
      color: var(--persona-text);
    }`;
}

export function getVibeControlsStyles(t: VibeCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
