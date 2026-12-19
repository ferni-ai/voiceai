/**
 * Stage Celebration Overlay & Mini-Journey Styles
 *
 * Verbatim CSS extracted from the monolith with literal values supplied by
 * the facade to preserve byte-for-byte visual parity.
 *
 * @module stage-celebration/styles-celebration
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { StageCssTokens } from './types.js';

function part1(t: StageCssTokens): string {
  return `
    /* ========================================================================
       CELEBRATION OVERLAY
       Centered modal with backdrop blur (per FERNI-SCREEN-GUIDELINES.md)
       ======================================================================== */
    .relationship-celebration {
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
    
    .relationship-celebration.visible {
      opacity: 1;
      visibility: visible;
    }
    
    .celebration-backdrop {
      position: absolute;
      inset: 0;
      background: ${t.c1};
    }

    .celebration-card {
      position: relative;
      background: ${t.c2};
      border: 1px solid ${t.c3};
      border-radius: var(--radius-xl, 20px);
      padding: var(--space-10, 40px) var(--space-12, 48px);
      text-align: center;
      max-width: clamp(294px, 90vw, 420px);
      width: calc(100% - var(--space-8, 32px));
      box-shadow: ${t.s1};
      transform: scale(0.9) translateY(20px);
      opacity: 0;
      transition: transform ${DURATION.MODERATE}ms ${EASING.SPRING},
                  opacity ${DURATION.MODERATE}ms ${EASING.STANDARD};
    }
    
    .relationship-celebration.visible .celebration-card {
      transform: scale(1) translateY(0);
      opacity: 1;
    }
    
    .celebration-icon {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 72px;
      height: 72px;
      margin: 0 auto var(--space-5, 20px);
      background: linear-gradient(135deg, ${t.c4} 0%, var(--persona-secondary) 100%);
      border-radius: var(--radius-full, 9999px);
      color: white;
      box-shadow: ${t.s2};
    }
    
    .celebration-icon svg {
      width: 32px;
      height: 32px;
    }
    
    /* Eyebrow text - per Brand Guidelines Section 4 */
    .celebration-eyebrow {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-overline, 11px);
      font-weight: var(--font-weight-bold, 700);
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: var(--color-accent-text);
      margin-bottom: var(--space-2, 8px);
    }
    
    .celebration-title {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-2xl, 28px);
      font-weight: var(--font-weight-bold, 700);
      color: ${t.c5};
      margin: 0 0 var(--space-3, 12px);
      line-height: var(--leading-tight, 1.2);
    }
    
    .celebration-message {
      font-family: var(--font-body, 'Inter', sans-serif);
      font-size: var(--text-base, 16px);
      color: ${t.c6};
      margin: 0 0 var(--space-6, 24px);
      line-height: var(--leading-relaxed, 1.6);
    }
    
    .celebration-stage-badge {
      display: inline-flex;
      align-items: center;
      gap: var(--space-3, 12px);
      padding: var(--space-3, 12px) var(--space-5, 20px);
      background: ${t.c7};
      border-radius: var(--radius-full, 9999px);
      margin-bottom: var(--space-6, 24px);
    }
    
    .stage-from {
      font-family: var(--font-body, 'Inter', sans-serif);
      font-size: var(--text-sm, 14px);
      color: ${t.c8};
      text-decoration: line-through;
    }
    
    .stage-arrow {
      color: var(--color-accent-text);`;
}

function part2(t: StageCssTokens): string {
  return `    }
    
    .stage-arrow svg {
      width: 16px;
      height: 16px;
    }
    
    .stage-to {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-sm, 14px);
      font-weight: var(--font-weight-semibold, 600);
      color: var(--color-accent-text);
    }
    
    /* Primary CTA button - per Brand Guidelines Section 8 */
    .celebration-dismiss {
      display: inline-flex;
      align-items: center;
      gap: var(--space-2, 8px);
      background: ${t.c9};
      color: white;
      border: none;
      padding: var(--space-4, 16px) var(--space-8, 32px);
      border-radius: var(--radius-full, 9999px);
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-button-md, 16px);
      font-weight: var(--font-weight-semibold, 600);
      cursor: pointer;
      transition: transform ${t.d1} ease-out, opacity ${t.d1} ease-out;
    }
    
    .celebration-dismiss:hover {
      background: var(--persona-secondary);
      transform: translateY(-2px);
      box-shadow: var(--shadow-lg);
    }
    
    .celebration-dismiss:active {
      transform: scale(0.98);
    }
    
    .celebration-dismiss-icon {
      opacity: 0;
      transform: translateX(-4px);
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
    }
    
    .celebration-dismiss:hover .celebration-dismiss-icon {
      opacity: 1;
      transform: translateX(0);
    }
    
    /* Mini Journey Map in Celebration */
    .celebration-journey-mini {
      margin-bottom: var(--space-4, 16px);
      padding: var(--space-2, 8px) 0;
    }
    
    .celebration-journey-path {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 0;
    }
    
    .celebration-journey-node {
      position: relative;
    }
    
    .celebration-journey-dot {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: ${t.c10};
      border: 2px solid ${t.c11};
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
    }
    
    .celebration-journey-node--past .celebration-journey-dot {
      background: ${t.c9};
      border-color: ${t.c9};
    }
    
    .celebration-journey-node--current .celebration-journey-dot {
      width: 16px;
      height: 16px;
      background: ${t.c9};
      border-color: ${t.c9};
      box-shadow: ${t.s3};
      animation: celebrationPulse ${t.d2} ease-in-out infinite;
    }
    
    @keyframes celebrationPulse {
      0%, 100% { box-shadow: ${t.s3}; }
      50% { box-shadow: ${t.s4}; }
    }
    
    .celebration-journey-node--future .celebration-journey-dot {
      opacity: 0.4;
    }
    
    .celebration-journey-connector {
      width: 24px;
      height: 2px;
      background: ${t.c10};
    }
    
    .celebration-journey-connector--filled {
      background: ${t.c9};
    }
    
    /* Unlocks Section */
    .celebration-unlocks {
      background: ${t.c7};
      border-radius: var(--radius-lg, 12px);`;
}

function part3(): string {
  return `      padding: var(--space-3, 12px) var(--space-4, 16px);
      margin-bottom: var(--space-5, 20px);
      text-align: left;
    }
    
    .celebration-unlocks-label {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-xs, 12px);`;
}

export function getCelebrationOverlayStyles(t: StageCssTokens): string {
  return `${part1(t)}\n${part2(t)}\n${part3()}`;
}
