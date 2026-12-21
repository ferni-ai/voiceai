/**
 * Shell, Header, Tabs, Loading & Stats Styles for Relationship Insights
 *
 * Verbatim CSS extracted from the original monolith with literal values
 * supplied by the facade to preserve byte-for-byte visual parity.
 *
 * @module ui/relationship-insights/styles-shell
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { RelationshipInsightsCssTokens } from './types.js';

function shellHeaderStyles(t: RelationshipInsightsCssTokens): string {
  return `
    /* =========================================================================
       RELATIONSHIP INSIGHTS DASHBOARD
       ========================================================================= */
    
    .relationship-insights-overlay {
      position: fixed;
      inset: 0;
      z-index: var(--z-modal);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      pointer-events: none;
      transition: opacity ${DURATION.NORMAL}ms ${EASING.STANDARD};
    }

    .relationship-insights-overlay.open {
      opacity: 1;
      pointer-events: auto;
    }

    .relationship-insights-backdrop {
      position: absolute;
      inset: 0;
      background: ${t.backdropBg};
    }

    .relationship-insights-modal {
      position: relative;
      width: 94%;
      max-width: clamp(392px, 90vw, 560px);
      max-height: 90vh;
      background: ${t.modalBg};
      border: 1px solid ${t.modalBorder};
      border-radius: var(--radius-xl, 20px);
      box-shadow: ${t.modalShadow};
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transform: scale(0.96) translateY(8px);
      transition: transform ${DURATION.NORMAL}ms ${EASING.SPRING};
    }

    .relationship-insights-overlay.open .relationship-insights-modal {
      transform: scale(1) translateY(0);
    }

    /* =========================================================================
       HEADER
       ========================================================================= */
    
    .ri-header {
      padding: var(--space-5, 1.25rem) var(--space-6, 1.5rem);
      border-bottom: 1px solid ${t.border08};
    }

    .ri-header-row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
    }

    .ri-header-title {
      display: flex;
      align-items: center;
      gap: var(--space-2, 0.5rem);
    }

    .ri-icon {
      color: var(--color-accent-text);
    }

    .ri-eyebrow {
      font-size: var(--text-xs, 0.75rem);
      font-weight: 600;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--color-accent-text);
      margin-bottom: var(--space-1, 0.25rem);
    }

    .ri-title {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-xl, 1.25rem);
      font-weight: 700;
      color: ${t.textPrimary};
      margin: 0;
      line-height: 1.2;
    }

    .ri-close {
      width: var(--space-10, 2.5rem);
      height: var(--space-10, 2.5rem);
      border: none;
      background: transparent;
      border-radius: var(--radius-full, 50%);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      color: ${t.textMuted};
      transition: background ${DURATION.FAST}ms, color ${DURATION.FAST}ms;
      margin: calc(-1 * var(--space-2, 0.5rem)) calc(-1 * var(--space-2, 0.5rem)) 0 0;
    }

    .ri-close:hover {
      background: ${t.bgTertiary06};
      color: ${t.textPrimary};
    }`;
}

function tabsLoadingStatsStyles(t: RelationshipInsightsCssTokens): string {
  return `

    /* =========================================================================
       TABS
       ========================================================================= */
    
    .ri-tabs {
      display: flex;
      gap: var(--space-1, 0.25rem);
      padding: var(--space-3, 0.75rem) var(--space-6, 1.5rem);
      border-bottom: 1px solid ${t.border06};
    }

    .ri-tab {
      flex: 1;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: var(--space-1-5, 0.375rem);
      padding: var(--space-2, 0.5rem) var(--space-3, 0.75rem);
      border: none;
      background: transparent;
      border-radius: var(--radius-lg, 1rem);
      font-size: var(--text-xs, 0.75rem);
      font-weight: 500;
      color: ${t.textMuted};
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .ri-tab:hover {
      background: ${t.bgTertiary04};
      color: ${t.textSecondary};
    }

    .ri-tab.active {
      background: ${t.personaPrimary};
      color: white;
    }

    .ri-tab svg {
      width: 14px;
      height: 14px;
    }

    /* =========================================================================
       CONTENT
       ========================================================================= */
    
    .ri-content {
      flex: 1;
      overflow-y: auto;
      padding: var(--space-5, 1.25rem) var(--space-6, 1.5rem);
    }

    /* =========================================================================
       LOADING STATE
       ========================================================================= */
    
    .ri-loading {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: var(--space-12, 3rem);
    }

    .ri-spinner {
      animation: ${t.spinAnimation};
      color: var(--color-accent-text);
      margin-bottom: var(--space-3, 0.75rem);
    }

    @keyframes ri-spin {
      from { transform: rotate(0deg); }
      to { transform: rotate(360deg); }
    }

    .ri-loading-text {
      font-size: var(--text-sm, 0.875rem);
      color: ${t.textMuted};
    }

    /* =========================================================================
       STATS GRID
       ========================================================================= */
    
    .ri-stats-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: var(--space-3, 0.75rem);
      margin-bottom: var(--space-5, 1.25rem);
    }

    .ri-stat {
      background: ${t.bgSecondary};
      border-radius: var(--radius-lg, 1rem);
      padding: var(--space-3, 0.75rem);
      text-align: center;
    }

    .ri-stat-value {
      font-size: var(--text-2xl, 1.5rem);
      font-weight: 700;
      color: ${t.textPrimary};
      line-height: 1;
    }
    .ri-stat-empty, .ri-chart-empty { font-size: var(--text-sm, 0.875rem); font-weight: 500; }
    .ri-stat-label {
      font-size: var(--text-xs, 0.75rem);
      color: ${t.textMuted};
      margin-top: var(--space-1, 0.25rem);
    }

    .ri-stat.highlight {
      background: ${t.personaTint10};
    }

    .ri-stat.highlight .ri-stat-value {
      color: var(--color-accent-text);
    }

    .ri-stat.warning {
      background: var(--color-semantic-error-tint);
    }

    .ri-stat.warning .ri-stat-value {
      color: ${t.errorColor};
    }`;
}

export function getRelationshipInsightsShellStyles(tokens: RelationshipInsightsCssTokens): string {
  return shellHeaderStyles(tokens) + tabsLoadingStatsStyles(tokens);
}
