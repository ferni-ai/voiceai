/**
 * Team Insights List Cards, Responsive & Dark Theme Styles
 *
 * Verbatim CSS extracted from the monolith with literal values supplied by
 * the facade to preserve byte-for-byte visual parity.
 *
 * @module team-insights/styles-list
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { TeamInsightsCssTokens } from './types.js';

function part1(t: TeamInsightsCssTokens): string {
  return `    /* Legacy fallback classes */
    .empty-icon {
      width: 48px;
      height: 48px;
      color: var(--persona-text);
      margin-bottom: var(--space-md);
    }
    
    .team-insights-subtext {
      font-size: ${t.f4};
      color: var(--color-text-muted);
      margin-top: var(--space-xs);
    }
    
    /* Insights List - Chat-like design */
    .team-insights-list {
      display: flex;
      flex-direction: column;
      gap: var(--space-md, 16px);
    }
    
    .team-insight-card {
      display: flex;
      gap: var(--space-sm, 12px);
      opacity: 0;
      transform: translateY(8px);
      animation: insightFadeIn ${DURATION.NORMAL}ms ${EASING.SPRING} forwards;
      animation-delay: var(--stagger-delay, ${t.d5});
    }
    
    @keyframes insightFadeIn {
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }
    
    .team-insight-card.insight-high-priority .insight-bubble {
      border-left: 3px solid ${t.c15};
      padding-left: var(--space-md, 16px);
    }
    
    .team-insight-card.insight-new .insight-avatar-pulse {
      animation: avatarPulse ${t.d6} ease-out;
    }
    
    @keyframes avatarPulse {
      0% { box-shadow: ${t.s2}; opacity: 0.4; }
      70% { box-shadow: ${t.s3}; opacity: 0; }
      100% { box-shadow: ${t.s2}; opacity: 0; }
    }
    
    /* Avatar - feels alive */
    .insight-avatar {
      position: relative;
      width: 40px;
      height: 40px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      flex-shrink: 0;
      animation: avatarBreathing ${t.d2} ease-in-out infinite;
    }
    
    @keyframes avatarBreathing {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.03); }
    }
    
    .insight-avatar-initial {
      font-size: ${t.f3};
      font-weight: 600;
      color: white;
    }
    
    .insight-avatar-pulse {
      position: absolute;
      inset: 0;
      border-radius: 50%;
      pointer-events: none;
    }
    
    /* Bubble - like a chat message */
    .insight-bubble {
      flex: 1;
      min-width: 0;
    }
    
    .insight-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: var(--space-xs, 6px);
    }
    
    .insight-source-name {
      font-size: var(--text-sm);
      font-weight: var(--font-weight-semibold);
      color: var(--color-text-primary);
    }

    .insight-actions {
      display: flex;
      flex-wrap: wrap;
      gap: var(--space-2);
      margin-top: var(--space-3);
    }

    .insight-action-btn {
      min-height: var(--tap-target-min, 44px);
      padding: var(--space-1) var(--space-3);
      border-radius: var(--radius-full);
      border: 1px solid var(--color-border-medium);
      background: transparent;`;
}

function part2(t: TeamInsightsCssTokens): string {
  return `      color: var(--color-text-secondary);
      font-family: var(--font-body);
      font-size: var(--text-xs);
      font-weight: var(--font-weight-medium);
      cursor: pointer;
    }

    .insight-action-btn:hover,
    .insight-action-btn:focus-visible {
      color: var(--color-text-primary);
      border-color: var(--color-accent-primary);
    }

    .insight-action-btn--talk {
      color: var(--color-accent-text);
    }

    .insight-action-btn:disabled {
      opacity: 0.5;
      cursor: default;
    }
    
    .insight-content {
      font-size: ${t.f6};
      color: var(--color-text-primary);
      margin: 0 0 var(--space-xs, 6px) 0;
      line-height: 1.55;
      font-style: italic;
    }
    
    .insight-context {
      font-size: ${t.f4};
      color: var(--color-text-muted);
      margin: 0;
      line-height: 1.4;
    }
    
    .insight-time {
      font-size: ${t.f7};
      color: var(--color-text-dimmed);
    }
    
    /* Footer */
    .team-insights-footer {
      padding: var(--space-md, 16px) var(--space-lg, 26px);
      border-top: 1px solid var(--color-border-subtle);
      text-align: center;
    }
    
    .team-insights-footer-text {
      font-size: ${t.f4};
      color: var(--color-text-muted);
      margin: 0;
      font-style: italic;
    }
    
    /* Responsive - Small Screens */
    @media (max-width: 400px) {
      .team-insights-empty__capabilities {
        grid-template-columns: 1fr;
      }
      
      .team-insights-empty__personas {
        gap: var(--space-xs, 4px);
      }
      
      .team-insights-empty__avatar {
        width: 38px;
        height: 38px;
        font-size: ${t.f7};
      }
      
      .team-insights-empty__persona-name {
        font-size: ${t.f1};
      }
    }
    
    @media (prefers-reduced-motion: reduce) {
      .team-insights-panel,
      .team-insights-content,
      .team-insight-card,
      .team-insights-trigger {
        transition: none;
      }
      .team-insights-spinner {
        animation: none;
      }
      .team-insight-card.insight-new {
        animation: none;
      }
    }
    
    /* ======================================
       DARK THEME - Team Insights
       ====================================== */
    
    [data-theme="midnight"] .team-insights-content {
      background: ${t.c16};
    }
    
    [data-theme="midnight"] .team-insights-empty__constellation-glow {
      background: radial-gradient(
        circle,
        ${t.c17} 0%,
        transparent 70%
      );
    }
    
    [data-theme="midnight"] .team-insights-empty__specialty {
      background: ${t.c18};
    }
    
    [data-theme="midnight"] .team-insights-empty__preview-card {
      background: linear-gradient(
        135deg,`;
}

function part3(t: TeamInsightsCssTokens): string {
  return `        ${t.c19},
        ${t.c20}
      );
      border-color: ${t.c21};
    }
    
    [data-theme="midnight"] .team-insights-empty__promise {
      background: ${t.c18};
    }
    
    [data-theme="midnight"] .team-insights-backdrop {
      background: ${t.c22};
    }
    
    [data-theme="midnight"] .team-insight-card {
      background: ${t.c18};
    }
    
    [data-theme="midnight"] .team-insight-card:hover {
      background: ${t.c23};
    }
  `;
}

export function getTeamInsightsListStyles(t: TeamInsightsCssTokens): string {
  return `${part1(t)}\n${part2(t)}\n${part3(t)}`;
}
