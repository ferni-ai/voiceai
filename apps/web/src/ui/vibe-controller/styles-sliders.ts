/**
 * Vibe Controller Lights & Climate Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module vibe-controller/styles-sliders
 */

import { DURATION } from '../../config/animation-constants.js';
import type { VibeCssTokens } from './types.js';

function part1(t: VibeCssTokens): string {
  return `
    .vibe-activity__icon svg {
      width: 20px;
      height: 20px;
    }

    .vibe-activity__name {
      font-size: ${t.fs3};
      font-weight: 500;
      color: ${t.c10};
      text-align: center;
    }

    .vibe-activity--active .vibe-activity__name {
      color: var(--persona-text);
    }

    /* Setup Flow */
    .vibe-setup {
      padding: var(--space-lg, 24px);
      background: ${t.c6};
      border-radius: var(--radius-lg, 16px);
      text-align: center;
    }

    .vibe-setup__icon {
      width: 64px;
      height: 64px;
      margin: 0 auto var(--space-md, 16px);
      background: ${t.c9};
      border-radius: var(--radius-full, 9999px);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--persona-text);
    }

    .vibe-setup__icon svg {
      width: 32px;
      height: 32px;
    }

    .vibe-setup__title {
      font-size: ${t.fs8};
      font-weight: 600;
      color: ${t.c3};
      margin: 0 0 var(--space-xs, 8px) 0;
    }

    .vibe-setup__desc {
      font-size: ${t.fs5};
      color: ${t.c4};
      margin: 0 0 var(--space-lg, 24px) 0;
      line-height: 1.5;
    }

    .vibe-setup__options {
      display: flex;
      flex-direction: column;
      gap: var(--space-sm, 12px);
      margin-bottom: var(--space-md, 16px);
    }

    .vibe-setup__option {
      display: flex;
      align-items: center;
      gap: var(--space-md, 16px);
      padding: var(--space-md, 16px);
      background: ${t.c1};
      border: 1px solid ${t.c2};
      border-radius: var(--radius-md, 12px);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .vibe-setup__option:hover {
      border-color: ${t.c8};
      transform: translateY(-1px);
    }

    .vibe-setup__option-icon {
      width: 40px;
      height: 40px;
      background: ${t.c5};
      border-radius: var(--radius-md, 8px);
      display: flex;
      align-items: center;
      justify-content: center;
      color: ${t.c10};
    }

    .vibe-setup__option-icon svg {
      width: 20px;
      height: 20px;
    }

    .vibe-setup__option-info {
      flex: 1;
      text-align: left;
    }

    .vibe-setup__option-name {
      font-size: ${t.fs2};
      font-weight: 500;
      color: ${t.c3};
    }

    .vibe-setup__option-desc {
      font-size: ${t.fs6};
      color: ${t.c4};
    }

    .vibe-setup__option-arrow {
      color: ${t.c16};
    }

    .vibe-setup__option-arrow svg {
      width: 16px;
      height: 16px;
    }`;
}

function part2(t: VibeCssTokens): string {
  return `
    .vibe-setup__skip {
      background: none;
      border: none;
      color: ${t.c4};
      font-size: ${t.fs5};
      cursor: pointer;
      padding: var(--space-sm, 8px);
    }

    .vibe-setup__skip:hover {
      color: ${t.c3};
    }

    /* Connection Status Badges */
    .vibe-connection-badge {
      display: inline-flex;
      align-items: center;
      gap: var(--space-xs, 4px);
      padding: var(--space-2xs, 4px) var(--space-sm, 10px);
      background: ${t.c18};
      border-radius: var(--radius-full, 9999px);
      font-size: ${t.fs3};
      color: ${t.c11};
    }

    .vibe-connection-badge--warning {
      background: ${t.c19};
      color: ${t.c20};
    }

    .vibe-connection-badge svg {
      width: 12px;
      height: 12px;
    }

    /* Loading State */
    .vibe-preset--loading,
    .vibe-activity--loading {
      opacity: 0.6;
      pointer-events: none;
    }

    .vibe-preset--loading .vibe-preset__icon,
    .vibe-activity--loading .vibe-activity__icon {
      animation: vibe-pulse ${t.d1} ease-in-out infinite;
    }

    @keyframes vibe-pulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.5; }
    }

    .vibe-control--loading .vibe-control__slider {
      opacity: 0.5;
      pointer-events: none;
    }

    .vibe-music__btn--loading,
    .vibe-not-connected__btn--loading {
      opacity: 0.7;
      pointer-events: none;
    }

    /* Ecobee PIN Dialog - Moved from inline styles */
    .ecobee-pin-dialog {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      z-index: var(--z-modal);
      background: ${t.c22};
    }

    .ecobee-pin-card {
      background: ${t.c1};
      border-radius: var(--radius-2xl, 20px);
      padding: var(--space-lg, 24px);
      max-width: 400px;
      text-align: center;
      box-shadow: var(--shadow-xl, 0 20px 60px ${t.c23});
    }

    .ecobee-pin-card h3 {
      color: ${t.c3};
      margin: 0 0 var(--space-md, 16px);
      font-size: ${t.fs9};
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    }

    .ecobee-pin-card__instructions {
      color: ${t.c10};
      margin: 0 0 var(--space-md, 16px);
    }

    .ecobee-pin-card__pin {
      font-size: ${t.fs10};
      font-weight: 700;
      letter-spacing: 0.5rem;
      color: var(--persona-text);
      padding: var(--space-md, 16px);
      background: ${t.c6};
      border-radius: var(--radius-lg, 12px);
      font-family: monospace;
      margin: 0 0 var(--space-md, 16px);
    }

    .ecobee-pin-card__steps {
      text-align: left;
      color: ${t.c10};
      padding-left: var(--space-lg, 20px);
      margin: 0 0 var(--space-md, 16px);
    }

    .ecobee-pin-card__steps li {
      margin: var(--space-xs, 8px) 0;
    }

    .ecobee-pin-card__expires {
      color: ${t.c4};
      font-size: ${t.fs5};
      margin: 0 0 var(--space-md, 16px);
    }`;
}

export function getVibeClimateStyles(t: VibeCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
