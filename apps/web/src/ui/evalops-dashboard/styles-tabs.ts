/**
 * EvalOps Dashboard Personas & Scenarios Tab Styles
 *
 * Verbatim CSS extracted from the monolith with literal values supplied by
 * the facade to preserve byte-for-byte visual parity.
 *
 * @module evalops-dashboard/styles-tabs
 */

import { DURATION } from '../../config/animation-constants.js';
import type { EvalOpsCssTokens } from './types.js';

function part1(t: EvalOpsCssTokens): string {
  return `      background: var(--color-semantic-success);
    }
    
    /* Personas Tab */
    .personas-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: var(--space-4, 16px);
    }
    
    .persona-detail-card {
      background: var(--color-background-elevated, white);
      border-radius: var(--radius-lg, 12px);
      padding: var(--space-4, 16px);
      box-shadow: ${t.c5};
    }
    
    .persona-header {
      display: flex;
      align-items: center;
      gap: var(--space-3, 12px);
      margin-bottom: var(--space-4, 16px);
    }
    
    .persona-avatar--large {
      width: 48px;
      height: 48px;
      font-size: ${t.f8};
    }
    
    .persona-title h4 {
      margin: 0;
      font-size: ${t.f7};
    }
    
    .persona-status {
      font-size: ${t.f6};
      padding: 2px 8px;
      border-radius: var(--radius-full, 999px);
    }
    
    .persona-status--healthy { background: var(--color-semantic-success-glow); color: var(--color-semantic-success); }
    .persona-status--warning { background: var(--color-semantic-warning-glow); color: var(--color-semantic-warning); }
    .persona-status--critical { background: var(--color-semantic-error-glow); color: var(--color-semantic-error); }
    
    .persona-metrics {
      margin-bottom: var(--space-4, 16px);
    }
    
    .metric {
      display: flex;
      align-items: center;
      gap: var(--space-2, 8px);
      padding: var(--space-2, 8px) 0;
    }
    
    .metric-label {
      flex: 1;
      font-size: ${t.f4};
      color: var(--color-text-muted);
    }
    
    .metric-bar {
      width: 80px;
      height: 6px;
      background: ${t.c3};
      border-radius: 3px;
      overflow: hidden;
    }
    
    .metric-fill {
      height: 100%;
      background: ${t.c6};
      transition: width ${DURATION.SLOW}ms;
    }
    
    .metric-value {
      font-size: ${t.f4};
      font-weight: 500;
      min-width: 60px;
      text-align: right;
    }
    
    .metric-value--warning {
      color: var(--color-semantic-warning);
    }
    
    .persona-actions {
      display: flex;
      gap: var(--space-2, 8px);
    }
    
    .persona-action-btn {
      flex: 1;
      padding: var(--space-2, 8px);
      background: var(--color-background-subtle);
      border: none;
      border-radius: var(--radius-md, 8px);
      cursor: pointer;
      font-size: ${t.f4};
      transition: background ${DURATION.FAST}ms;
    }
    
    .persona-action-btn:hover {
      background: ${t.c9};
    }
    
    /* Section headers */
    .overview-section {
      margin-bottom: var(--space-6, 24px);
    }
    
    .overview-section h3 {
      font-size: ${t.f7};
      font-weight: 600;`;
}

function part2(t: EvalOpsCssTokens): string {
  return `      margin-bottom: var(--space-4, 16px);
      color: var(--color-text-primary);
    }
    
    /* Scenarios Tab */
    .scenarios-summary {
      padding: var(--space-3, 12px);
      background: var(--color-background-subtle);
      border-radius: var(--radius-md, 8px);
      margin-bottom: var(--space-4, 16px);
      font-size: ${t.f3};
      color: var(--color-text-muted);
    }
    
    .divider {
      margin: 0 var(--space-2, 8px);
    }
    
    .scenario-category {
      margin-bottom: var(--space-4, 16px);
    }
    
    .scenario-category h4 {
      font-size: ${t.f3};
      font-weight: 600;
      margin-bottom: var(--space-2, 8px);
      color: var(--color-text-secondary);
    }
    
    .scenario-item {
      display: flex;
      align-items: center;
      gap: var(--space-2, 8px);
      padding: var(--space-2, 8px);
      border-radius: var(--radius-sm, 6px);
      transition: background ${DURATION.FAST}ms;
    }
    
    .scenario-item:hover {
      background: var(--color-background-subtle);
    }
    
    .scenario-item--passed .scenario-status { color: var(--color-semantic-success); }
    .scenario-item--failed .scenario-status { color: var(--color-semantic-error); }
    
    .scenario-name {
      flex: 1;
      font-size: ${t.f3};
    }
    
    .scenario-score {
      font-size: ${t.f4};
      color: var(--color-text-muted);
    }
    
    .scenario-run-btn {
      background: transparent;
      border: none;
      cursor: pointer;
      padding: var(--space-1, 4px);
      color: var(--color-text-muted);
      opacity: 0;
      transition: opacity ${DURATION.FAST}ms;
    }
    
    .scenario-item:hover .scenario-run-btn {
      opacity: 1;
    }
    
    .scenarios-actions {
      padding-top: var(--space-4, 16px);
      border-top: 1px solid ${t.c3};
    }
  `;
}

export function getEvalOpsTabStyles(t: EvalOpsCssTokens): string {
  return `${part1(t)}\n${part2(t)}`;
}
