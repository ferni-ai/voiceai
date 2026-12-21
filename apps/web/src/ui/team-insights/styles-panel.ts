/**
 * Team Insights Panel Shell & Header Styles
 *
 * Verbatim CSS extracted from the monolith with literal values supplied by
 * the facade to preserve byte-for-byte visual parity.
 *
 * @module team-insights/styles-panel
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { TeamInsightsCssTokens } from './types.js';

function part1(t: TeamInsightsCssTokens): string {
  return `
    /* Panel (its trigger button is styled in engagement-trigger.ui.ts) */
    .team-insights-panel {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      visibility: hidden;
      transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD},
                  visibility ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }
    
    .team-insights-panel.is-open {
      opacity: 1;
      visibility: visible;
    }
    
    .team-insights-backdrop {
      position: absolute;
      inset: 0;
      background: ${t.c7};
    }
    
    .team-insights-content {
      position: relative;
      width: 90%;
      max-width: 460px;
      max-height: 85vh;
      background: ${t.c8};
      border-radius: var(--radius-2xl, 24px);
      box-shadow: var(--shadow-2xl);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transform: scale(0.95);
      transition: transform ${DURATION.NORMAL}ms ${EASING.SPRING};
    }
    
    .team-insights-panel.is-open .team-insights-content {
      transform: scale(1);
    }
    
    /* Header */
    .team-insights-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--space-lg, 26px);
      border-bottom: 1px solid var(--color-border-subtle);
    }
    
    .team-insights-header-left {
      display: flex;
      align-items: center;
      gap: var(--space-md, 16px);
    }
    
    .team-insights-icon {
      width: 32px;
      height: 32px;
      color: var(--color-accent-text);
    }
    
    .team-insights-eyebrow {
      font-size: ${t.f1};
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.1em;
      color: var(--color-accent-text);
      margin: 0 0 2px 0;
    }
    
    .team-insights-title {
      font-size: ${t.f2};
      font-weight: 600;
      color: var(--color-text-primary);
      margin: 0;
    }
    
    .team-insights-header-actions {
      display: flex;
      gap: var(--space-sm, 8px);
    }
    
    .team-insights-refresh,
    .team-insights-close {
      width: 36px;
      height: 36px;
      border-radius: var(--radius-full);
      border: none;
      background: transparent;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--color-text-secondary);
      transition: all ${DURATION.FAST}ms ${EASING.STANDARD};
    }
    
    .team-insights-refresh:hover,
    .team-insights-close:hover {
      background: var(--color-bg-secondary);
      color: var(--color-text-primary);
    }
    
    .team-insights-refresh:focus-visible,
    .team-insights-close:focus-visible {
      outline: 2px solid var(--color-accent-primary);
      outline-offset: 2px;
    }
    
    .team-insights-refresh svg,`;
}

function part2(t: TeamInsightsCssTokens): string {
  return `    .team-insights-close svg {
      width: 20px;
      height: 20px;
    }
    
    /* Body */
    .team-insights-body {
      flex: 1;
      overflow-y: auto;
      padding: var(--space-lg, 26px);
    }
    
    .team-insights-loading,
    .team-insights-error {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: var(--space-xl, 42px);
      color: var(--color-text-secondary);
    }
    
    .team-insights-spinner {
      width: 32px;
      height: 32px;
      border: 3px solid var(--color-border-subtle);
      border-top-color: var(--persona-text);
      border-radius: var(--radius-full);
      animation: spin ${t.d1} linear infinite;
      margin-bottom: var(--space-md);
    }
    
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    
    /* ======================================
       EMPTY STATE - "Six Minds" Constellation Design
       ====================================== */
    
    .team-insights-empty {
      padding: 0;
    }
    
    /* Constellation Visualization */
    .team-insights-empty__constellation {
      position: relative;
      width: 240px;
      height: 200px;
      margin: 0 auto var(--space-md, 16px);
    }
    
    .team-insights-empty__constellation-glow {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 180px;
      height: 180px;
      background: radial-gradient(
        circle,
        ${t.c9} 0%,
        transparent 70%
      );
      border-radius: 50%;
      animation: teamConstellationGlow ${t.d2} ease-in-out infinite;
    }
    
    @keyframes teamConstellationGlow {
      0%, 100% { opacity: 0.5; transform: translate(-50%, -50%) scale(1); }
      50% { opacity: 1; transform: translate(-50%, -50%) scale(1.15); }
    }
    
    /* Central Ferni */
    .team-insights-empty__central {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      z-index: 3;
    }
    
    .team-insights-empty__central-ring {
      position: absolute;
      inset: -8px;
      border-radius: 50%;
      background: linear-gradient(
        135deg,
        ${t.c10} 0%,
        transparent 50%
      );
      opacity: 0.2;
      animation: teamCentralPulse ${t.d3} ease-in-out infinite;
    }
    
    @keyframes teamCentralPulse {
      0%, 100% { transform: scale(1); opacity: 0.2; }
      50% { transform: scale(1.2); opacity: 0.3; }
    }
    
    .team-insights-empty__central-avatar {
      width: 56px;
      height: 56px;
      border-radius: 50%;
      background: linear-gradient(
        135deg,
        ${t.c1},
        ${t.c11}
      );
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
      box-shadow: `;
}

function part3(t: TeamInsightsCssTokens): string {
  return `        0 4px 20px ${t.c12},
        inset 0 1px 0 ${t.c13};
    }
    
    .team-insights-empty__central-avatar svg {`;
}

export function getTeamInsightsPanelStyles(t: TeamInsightsCssTokens): string {
  return `${part1(t)}\n${part2(t)}\n${part3(t)}`;
}
