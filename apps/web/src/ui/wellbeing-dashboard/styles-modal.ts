/**
 * Wellbeing Dashboard Modal, Score Ring & Dimension Card Base Styles
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve pixel-for-pixel visual parity.
 *
 * @module wellbeing-dashboard/styles-modal
 */

import type { WellbeingCssTokens } from './types.js';

function part1(t: WellbeingCssTokens): string {
  return `
  .wellbeing-modal-overlay {
    position: fixed;
    inset: 0;
    z-index: var(--z-tooltip);
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    pointer-events: none;
    transition: opacity ${t.dNormal} ease-out;
  }
  
  .wellbeing-modal-overlay.visible {
    opacity: 1;
    pointer-events: auto;
  }
  
  .wellbeing-modal-backdrop {
    position: absolute;
    inset: 0;
    background: ${t.cInk75};
  }
  
  .wellbeing-modal {
    position: relative;
    width: 95%;
    max-width: clamp(504px, 90vw, 720px);
    max-height: 90vh;
    background: var(--color-bg-elevated, ${t.cBgElev});
    border: 1px solid var(--color-border-subtle, ${t.cInk08});
    border-radius: var(--radius-xl, 20px);
    box-shadow: ${t.s1};
    overflow: hidden;
    display: flex;
    flex-direction: column;
    transform: scale(0.95);
    transition: transform ${t.dSlow} var(--ease-spring);
  }
  
  .wellbeing-modal-overlay.visible .wellbeing-modal {
    transform: scale(1);
  }
  
  .wellbeing-modal__header {
    padding: var(--space-6, 24px);
    border-bottom: 1px solid var(--color-border-subtle, ${t.cWarm10});
    flex-shrink: 0;
    text-align: center;
  }
  
  .wellbeing-modal__eyebrow {
    font-size: ${t.f11};
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-ferni-text);
    margin-bottom: var(--space-1, 4px);
  }
  
  .wellbeing-modal__title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.f28};
    font-weight: 700;
    color: var(--color-text-primary);
    margin: 0;
  }
  
  .wellbeing-modal__subtitle {
    font-size: ${t.f14};
    color: var(--color-text-secondary);
    margin-top: var(--space-1, 4px);
  }
  
  .wellbeing-modal__close {
    position: absolute;
    top: var(--space-4, 16px);
    inset-inline-end: var(--space-4, 16px);
    width: 32px;
    height: 32px;
    border-radius: 50%;
    border: none;
    background: var(--color-background-subtle, ${t.cWarm05});
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--color-text-secondary);
    transition: all ${t.dFast} ease;
  }
  
  .wellbeing-modal__close:hover {
    background: var(--color-background-hover, ${t.cWarm10});
    color: var(--color-text-primary);
  }
  
  .wellbeing-modal__content {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-6, 24px);
  }
  
  /* Overall Score Ring */
  .wellbeing-score-section {
    display: flex;
    flex-direction: column;
    align-items: center;
    margin-bottom: var(--space-8, 32px);
  }
  
  .wellbeing-score-ring {
    position: relative;
    width: min(160px, 100%);
    height: 160px;
  }
  
  .wellbeing-score-ring svg {
    transform: rotate(-90deg);
  }`;
}

function part2(t: WellbeingCssTokens): string {
  return `  
  .wellbeing-score-ring__background {
    fill: none;
    stroke: var(--color-border-subtle, ${t.cWarm10});
    stroke-width: 12;
  }
  
  .wellbeing-score-ring__progress {
    fill: none;
    stroke-width: 12;
    stroke-linecap: round;
    transition: stroke-dashoffset ${t.dEnt} var(--ease-expo-out, ease-out);
  }
  
  .wellbeing-score-ring__value {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
  }
  
  .wellbeing-score-ring__number {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.f48};
    font-weight: 700;
    color: var(--color-text-primary);
    line-height: 1;
  }
  
  .wellbeing-score-ring__label {
    font-size: ${t.f12};
    color: var(--color-text-secondary);
    margin-top: var(--space-1, 4px);
  }
  
  .wellbeing-score-trend {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    margin-top: var(--space-3, 12px);
    font-size: ${t.f14};
    font-weight: 500;
  }
  
  .wellbeing-score-trend--improving {
    color: var(--color-ferni-text);
  }
  
  .wellbeing-score-trend--stable {
    color: var(--color-text-secondary);
  }
  
  .wellbeing-score-trend--declining {
    color: var(--color-maya-text);
  }
  
  /* Dimension Cards */
  .wellbeing-dimensions {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: var(--space-4, 16px);
    margin-bottom: var(--space-8, 32px);
  }
  
  .wellbeing-dimension-card {
    background: var(--color-background-subtle, ${t.cWarm03});
    border-radius: var(--radius-lg, 12px);
    padding: var(--space-4, 16px);
    border: 1px solid transparent;
    transition: all ${t.dFast} ease;
  }
  
  .wellbeing-dimension-card:hover {
    border-color: var(--color-border-subtle, ${t.cWarm10});
  }
  
  .wellbeing-dimension-card__header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: var(--space-3, 12px);
  }
  
  .wellbeing-dimension-card__name {
    font-weight: 600;
    font-size: ${t.f15};
    color: var(--color-text-primary);
  }
  
  .wellbeing-dimension-card__score {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.f24};
    font-weight: 700;
  }
  
  .wellbeing-dimension-card__trend {
    font-size: ${t.f12};
    padding: 2px 6px;
    border-radius: var(--radius-full, 9999px);
    font-weight: 500;
  }
  
  .wellbeing-dimension-card__trend--up {
    background: var(--persona-tint, ${t.cFrn10});
    color: var(--color-ferni-text);
  }
  
  .wellbeing-dimension-card__trend--stable {
    background: var(--color-background-subtle, ${t.cWarm10});
    color: var(--color-text-secondary);
  }
  
  .wellbeing-dimension-card__trend--down {
    background: var(--color-maya-tint, ${t.cMya10});
    color: var(--color-maya-text);
  }`;
}

export function getWellbeingModalStyles(t: WellbeingCssTokens): string {
  return `${part1(t)}
${part2(t)}`;
}
