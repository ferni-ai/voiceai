/**
 * Vibe Controller Setup & Dialog Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module vibe-controller/styles-ecobee
 */

import { DURATION } from '../../config/animation-constants.js';
import type { VibeCssTokens } from './types.js';

function part1(t: VibeCssTokens): string {
  return `
    .ecobee-pin-card__cancel {
      background: transparent;
      border: 1px solid ${t.c21};
      border-radius: var(--radius-lg, 12px);
      padding: var(--space-sm, 12px) var(--space-lg, 20px);
      color: ${t.c10};
      cursor: pointer;
      font-size: ${t.fs4};
      transition: all ${DURATION.FAST}ms;
    }

    .ecobee-pin-card__cancel:hover {
      background: ${t.c6};
      border-color: ${t.c17};
    }

    .ecobee-pin-card__cancel:focus-visible {
      outline: 2px solid ${t.c8};
      outline-offset: 2px;
    }

    /* Reduced Motion */
    @media (prefers-reduced-motion: reduce) {
      .vibe-overlay,
      .vibe-panel,
      .vibe-preset,
      .vibe-music__btn,
      .vibe-temp__btn,
      .vibe-control__slider::-webkit-slider-thumb,
      .ecobee-pin-card__cancel {
        transition: none;
      }

      .vibe-preset--loading .vibe-preset__icon,
      .vibe-activity--loading .vibe-activity__icon {
        animation: none;
      }
    }
  `;
}

export function getVibeSetupAndDialogStyles(t: VibeCssTokens): string {
  return `${part1(t)}`;
}
