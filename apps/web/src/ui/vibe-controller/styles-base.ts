/**
 * Vibe Controller Base Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module vibe-controller/styles-base
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { VibeCssTokens } from './types.js';

function part1(t: VibeCssTokens): string {
  return `
    .vibe-overlay {
      position: fixed;
      inset: 0;
      background: ${t.c22};
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: var(--z-modal-backdrop);
      opacity: 0;
      visibility: hidden;
      transition: opacity ${DURATION.SLOW}ms ${EASING.OUT_EXPO}, visibility ${DURATION.SLOW}ms;
      padding: var(--space-md, 16px);
    }

    .vibe-overlay--visible {
      opacity: 1;
      visibility: visible;
    }

    .vibe-panel {
      background: ${t.c1};
      border-radius: var(--radius-2xl, 24px);
      max-width: 560px;
      width: 100%;
      max-height: calc(100vh - 64px);
      overflow: hidden;
      display: flex;
      flex-direction: column;
      box-shadow: var(--shadow-xl, 0 20px 60px ${t.c23});
      transform: scale(0.95) translateY(20px);
      transition: transform ${DURATION.SLOW}ms ${EASING.SPRING};
    }

    .vibe-overlay--visible .vibe-panel {
      transform: scale(1) translateY(0);
    }

    /* Header */
    .vibe-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--space-lg, 24px);
      border-bottom: 1px solid ${t.c2};
    }

`;
}

export function getVibeBaseStyles(t: VibeCssTokens): string {
  return `${part1(t)}`;
}
