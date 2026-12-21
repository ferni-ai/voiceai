/**
 * Stage Celebration Unlocks & Dark Theme Styles
 *
 * Verbatim CSS extracted from the monolith with literal values supplied by
 * the facade to preserve byte-for-byte visual parity.
 *
 * @module stage-celebration/styles-celebration-dark
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { StageCssTokens } from './types.js';

function part1(t: StageCssTokens): string {
  return `      font-weight: var(--font-weight-semibold, 600);
      color: ${t.c8};
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin: 0 0 var(--space-2, 8px);
    }
    
    .celebration-unlocks-list {
      list-style: none;
      padding: 0;
      margin: 0;
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2, 8px);
    }
    
    .celebration-unlock-item {
      display: inline-flex;
      align-items: center;
      gap: var(--space-1, 4px);
      font-size: var(--text-sm, 14px);
      color: ${t.c5};
      background: ${t.c12};
      padding: var(--space-1, 4px) var(--space-2, 8px);
      border-radius: var(--radius-full, 9999px);
      animation: unlockFadeIn ${DURATION.NORMAL}ms ${EASING.SPRING} backwards;
    }
    
    .celebration-unlock-item:nth-child(1) { animation-delay: ${t.d3}; }
    .celebration-unlock-item:nth-child(2) { animation-delay: ${t.d1}; }
    .celebration-unlock-item:nth-child(3) { animation-delay: ${t.d4}; }
    
    @keyframes unlockFadeIn {
      from {
        opacity: 0;
        transform: translateY(8px) scale(0.9);
      }
      to {
        opacity: 1;
        transform: translateY(0) scale(1);
      }
    }
    
    .celebration-unlock-item svg {
      width: 12px;
      height: 12px;
      color: var(--color-accent-text);
    }
    
    /* Dark theme - Celebration Enhancements */
    [data-theme="midnight"] .celebration-journey-dot {
      background: ${t.c13};
      border-color: ${t.c14};
    }
    
    [data-theme="midnight"] .celebration-journey-node--past .celebration-journey-dot,
    [data-theme="midnight"] .celebration-journey-node--current .celebration-journey-dot {
      background: ${t.c15};
      border-color: ${t.c15};
    }
    
    [data-theme="midnight"] .celebration-journey-connector {
      background: ${t.c13};
    }
    
    [data-theme="midnight"] .celebration-journey-connector--filled {
      background: ${t.c15};
    }
    
    [data-theme="midnight"] .celebration-unlocks {
      background: ${t.c16};
    }
    
    [data-theme="midnight"] .celebration-unlock-item {
      background: ${t.c17};
      color: ${t.c18};
    }
    
    /* ========================================================================
       JOURNEY PANEL
       Centered floating modal (per FERNI-SCREEN-GUIDELINES.md)
       ======================================================================== */
    .journey-panel {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      visibility: hidden;
      transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD}, 
                  visibility ${DURATION.SLOW}ms ${EASING.STANDARD};
    }
    
    .journey-panel.visible {
      opacity: 1;
      visibility: visible;
    }
    
    .journey-backdrop {
      position: absolute;
      inset: 0;
      background: ${t.c1};
    }

    .journey-card {
      position: relative;
      background: ${t.c2};
      border: 1px solid ${t.c3};
      border-radius: var(--radius-xl, 20px);
      max-width: clamp(336px, 90vw, 480px);
      width: calc(100% - var(--space-8, 32px));
      max-height: calc(100vh - var(--space-16, 64px));
      overflow: hidden;`;
}

function part2(t: StageCssTokens): string {
  return `      display: flex;
      flex-direction: column;
      box-shadow: ${t.s1};
      transform: scale(0.9) translateY(20px);
      opacity: 0;
      transition: transform ${DURATION.MODERATE}ms ${EASING.SPRING},
                  opacity ${DURATION.MODERATE}ms ${EASING.STANDARD};
    }
    
    .journey-panel.visible .journey-card {
      transform: scale(1) translateY(0);
      opacity: 1;
    }
    
    .journey-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--space-5, 20px) var(--space-6, 24px);
      border-bottom: 1px solid ${t.c19};
    }
    
    .journey-header-text {
      display: flex;
      flex-direction: column;
      gap: var(--space-1, 4px);
    }
    
    /* Eyebrow for header */
    .journey-eyebrow {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-overline, 11px);
      font-weight: var(--font-weight-bold, 700);
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: var(--color-accent-text);
    }
    
    .journey-title {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-lg, 18px);
      font-weight: var(--font-weight-semibold, 600);
      color: ${t.c5};
      margin: 0;
    }
    
    .journey-close {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 36px;
      height: 36px;
      padding: 0;
      background: ${t.c7};
      border: none;
      border-radius: var(--radius-full, 9999px);
      color: ${t.c6};
      cursor: pointer;
      transition: transform ${t.d1} ease-out, opacity ${t.d1} ease-out;
    }
    
    .journey-close:hover {
      background: ${t.c20};
      color: ${t.c5};
    }
    
    .journey-close svg {
      width: 18px;
      height: 18px;
    }
    
    .journey-content {
      flex: 1;
      overflow-y: auto;
      padding: var(--space-6, 24px);
    }
    
    /* Current Stage Section */
    .current-stage-section {
      display: flex;
      align-items: flex-start;
      gap: var(--space-4, 16px);
      margin-bottom: var(--space-6, 24px);
    }
    
    .stage-icon {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 56px;
      height: 56px;
      background: linear-gradient(135deg, ${t.c4} 0%, var(--persona-secondary) 100%);
      border-radius: var(--radius-lg, 12px);
      color: white;
      flex-shrink: 0;
      box-shadow: ${t.s5};
    }
    
    .stage-icon svg {
      width: 28px;
      height: 28px;
    }
    
    .stage-info {
      flex: 1;
    }
    
    .stage-label {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-overline, 11px);
      font-weight: var(--font-weight-bold, 700);
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: ${t.c8};
      margin-bottom: var(--space-1, 4px);`;
}

function part3(): string {
  return `    }
    
    .stage-name {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-xl, 20px);
      font-weight: var(--font-weight-semibold, 600);
      color: var(--color-accent-text);
      margin-bottom: var(--space-1, 4px);`;
}

export function getCelebrationUnlocksStyles(t: StageCssTokens): string {
  return `${part1(t)}\n${part2(t)}\n${part3()}`;
}
