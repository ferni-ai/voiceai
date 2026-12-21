/**
 * EvalOps Dashboard Shell, Header, Tabs & Overview Styles
 *
 * Verbatim CSS extracted from the monolith with literal values supplied by
 * the facade to preserve byte-for-byte visual parity.
 *
 * @module evalops-dashboard/styles-shell
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { EvalOpsCssTokens } from './types.js';

function part1(t: EvalOpsCssTokens): string {
  return `
    .evalops-container {
      position: fixed;
      inset: 0;
      z-index: var(--z-tooltip);
      display: flex;
      align-items: center;
      justify-content: center;
      opacity: 0;
      transition: opacity ${DURATION.SLOW}ms ${EASING.STANDARD};
    }
    
    .evalops-container--visible {
      opacity: 1;
    }
    
    .evalops-backdrop {
      position: absolute;
      inset: 0;
      background: ${t.c1};
    }
    
    .evalops-modal {
      position: relative;
      width: 90%;
      max-width: min(1000px, 100%);
      max-height: 85vh;
      background: var(--color-background-elevated);
      border-radius: var(--radius-2xl, 20px);
      box-shadow: ${t.c2};
      display: flex;
      flex-direction: column;
      overflow: hidden;
      transform: scale(0.95);
      transition: transform ${DURATION.SLOW}ms ${EASING.SPRING};
    }
    
    .evalops-container--visible .evalops-modal {
      transform: scale(1);
    }
    
    .evalops-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: var(--space-4, 16px) var(--space-6, 24px);
      border-bottom: 1px solid ${t.c3};
    }
    
    .evalops-header .eyebrow {
      font-size: ${t.f1};
      font-weight: 600;
      letter-spacing: 0.1em;
      color: var(--color-text-muted);
      text-transform: uppercase;
    }
    
    .evalops-header h2 {
      margin: var(--space-1, 4px) 0 0;
      font-size: ${t.f2};
      font-weight: 600;
      color: var(--color-text-primary);
    }
    
    .header-actions {
      display: flex;
      gap: var(--space-2, 8px);
    }
    
    .close-btn, .refresh-btn {
      background: transparent;
      border: none;
      cursor: pointer;
      padding: var(--space-2, 8px);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-secondary);
      transition: background ${DURATION.FAST}ms;
    }
    
    .close-btn:hover, .refresh-btn:hover {
      background: ${t.c4};
    }
    
    .evalops-tabs {
      display: flex;
      gap: var(--space-1, 4px);
      padding: var(--space-2, 8px) var(--space-6, 24px);
      border-bottom: 1px solid ${t.c3};
      background: var(--color-background-subtle);
    }
    
    .tab-btn {
      display: flex;
      align-items: center;
      gap: var(--space-2, 8px);
      padding: var(--space-2, 8px) var(--space-4, 16px);
      background: transparent;
      border: none;
      border-radius: var(--radius-md, 8px);
      cursor: pointer;
      font-size: ${t.f3};
      color: var(--color-text-secondary);
      transition: all ${DURATION.FAST}ms;
    }
    
    .tab-btn:hover {
      background: ${t.c4};
    }
    
    .tab-btn.active {
      background: var(--color-background-elevated, white);
      color: var(--color-text-secondary);
      font-weight: 500;
      box-shadow: ${t.c5};
    }`;
}

function part2(t: EvalOpsCssTokens): string {
  return `    
    .evalops-content {
      flex: 1;
      overflow-y: auto;
      padding: var(--space-6, 24px);
    }
    
    .evalops-footer {
      padding: var(--space-3, 12px) var(--space-6, 24px);
      border-top: 1px solid ${t.c3};
      background: var(--color-background-subtle);
    }
    
    .status-text {
      font-size: ${t.f4};
      color: var(--color-text-muted);
    }
    
    /* Overview Tab */
    .overview-cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: var(--space-4, 16px);
      margin-bottom: var(--space-6, 24px);
    }
    
    .overview-card {
      display: flex;
      align-items: center;
      gap: var(--space-3, 12px);
      padding: var(--space-4, 16px);
      background: var(--color-background-elevated, white);
      border-radius: var(--radius-lg, 12px);
      box-shadow: ${t.c5};
    }
    
    .card-icon {
      width: 40px;
      height: 40px;
      border-radius: var(--radius-md, 8px);
      display: flex;
      align-items: center;
      justify-content: center;
      color: white;
    }
    
    .card-icon--primary { background: var(--persona-primary, var(--color-accent-primary)); }
    .card-icon--success { background: var(--color-semantic-success); }
    .card-icon--info { background: var(--color-semantic-info); }
    .card-icon--warning { background: var(--color-semantic-warning); }
    
    .card-content {
      flex: 1;
    }
    
    .card-value {
      display: block;
      font-size: ${t.f5};
      font-weight: 600;
      color: var(--color-text-primary);
    }
    
    .card-label {
      font-size: ${t.f4};
      color: var(--color-text-muted);
    }
    
    .card-trend {
      padding: var(--space-1, 4px);
    }
    
    .card-trend--up { color: var(--color-semantic-success); }
    .card-trend--down { color: var(--color-semantic-error); }
    
    /* Persona Health Grid */
    .persona-health-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: var(--space-3, 12px);
    }
    
    .persona-health-card {
      display: flex;
      align-items: center;
      gap: var(--space-3, 12px);
      padding: var(--space-3, 12px);
      background: var(--color-background-elevated, white);
      border-radius: var(--radius-md, 8px);
      border-left: 3px solid;
    }
    
    .persona-health-card--healthy { border-color: var(--color-semantic-success); }
    .persona-health-card--warning { border-color: var(--color-semantic-warning); }
    .persona-health-card--critical { border-color: var(--color-semantic-error); }
    
    .persona-avatar {
      width: 40px;
      height: 40px;
      border-radius: 50%;
      background: ${t.c6};`;
}

export function getEvalOpsShellStyles(t: EvalOpsCssTokens): string {
  return `${part1(t)}\n${part2(t)}`;
}
