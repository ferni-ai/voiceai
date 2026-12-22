/**
 * EvalOps Dashboard Actions, Config, Toggles & Toast Styles
 *
 * Verbatim CSS extracted from the monolith with literal values supplied by
 * the facade to preserve byte-for-byte visual parity.
 *
 * @module evalops-dashboard/styles-controls
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { EvalOpsCssTokens } from './types.js';

function part1(t: EvalOpsCssTokens): string {
  return `      color: white;
      display: flex;
      align-items: center;
      justify-content: center;
      font-weight: 600;
    }
    
    .persona-info {
      flex: 1;
    }
    
    .persona-name {
      font-weight: 500;
      font-size: ${t.f3};
    }
    
    .persona-score-bar {
      height: 6px;
      background: ${t.c3};
      border-radius: 3px;
      margin: var(--space-1, 4px) 0;
      overflow: hidden;
    }
    
    .score-fill {
      height: 100%;
      background: ${t.c6};
      border-radius: 3px;
      transition: width ${DURATION.SLOW}ms ${EASING.STANDARD};
    }
    
    .persona-score {
      font-size: ${t.f6};
      color: var(--color-text-muted);
    }
    
    /* Quick Actions */
    .quick-actions {
      display: flex;
      gap: var(--space-3, 12px);
    }
    
    .action-btn {
      display: flex;
      align-items: center;
      gap: var(--space-2, 8px);
      padding: var(--space-2, 8px) var(--space-4, 16px);
      background: var(--color-background-elevated, white);
      border: 1px solid ${t.c3};
      border-radius: var(--radius-md, 8px);
      cursor: pointer;
      font-size: ${t.f3};
      transition: all ${DURATION.FAST}ms;
    }
    
    .action-btn:hover {
      border-color: var(--color-text-secondary);
      background: ${t.c7};
    }
    
    .action-btn--primary {
      background: ${t.c6};
      color: white;
      border-color: transparent;
    }
    
    .action-btn--primary:hover {
      background: var(--persona-secondary);
    }
    
    /* Config Tab */
    .config-section {
      margin-bottom: var(--space-6, 24px);
    }
    
    .config-section h3 {
      font-size: ${t.f7};
      font-weight: 600;
      margin-bottom: var(--space-4, 16px);
      color: var(--color-text-primary);
    }
    
    .config-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      padding: var(--space-3, 12px) 0;
      border-bottom: 1px solid ${t.c8};
    }
    
    .config-label {
      flex: 1;
    }
    
    .label-text {
      display: block;
      font-weight: 500;
      color: var(--color-text-primary);
    }
    
    .label-desc {
      font-size: ${t.f4};
      color: var(--color-text-muted);
    }
    
    /* Toggle Switch */
    .toggle {
      position: relative;
      width: 48px;
      height: 26px;
    }
    
    .toggle input {
      opacity: 0;
      width: 0;`;
}

function part2(t: EvalOpsCssTokens): string {
  return `      height: 0;
    }
    
    .toggle-slider {
      position: absolute;
      inset: 0;
      background: var(--color-border);
      border-radius: 26px;
      cursor: pointer;
      transition: ${DURATION.FAST}ms;
    }
    
    .toggle-slider:before {
      content: '';
      position: absolute;
      width: 20px;
      height: 20px;
      left: 3px;
      bottom: 3px;
      background: white;
      border-radius: 50%;
      transition: ${DURATION.FAST}ms;
    }
    
    .toggle input:checked + .toggle-slider {
      background: ${t.c6};
    }
    
    .toggle input:checked + .toggle-slider:before {
      transform: translateX(22px);
    }
    
    /* Range Input */
    .config-input {
      display: flex;
      align-items: center;
      gap: var(--space-2, 8px);
    }
    
    .config-input input[type="range"] {
      width: min(150px, 100%);
      accent-color: var(--color-text-secondary);
    }
    
    .range-value {
      font-size: ${t.f3};
      font-weight: 500;
      min-width: 40px;
    }
    
    /* Loading & Error */
    .evalops-loading, .evalops-error, .evalops-empty {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      padding: var(--space-12, 48px);
      text-align: center;
      color: var(--color-text-muted);
    }
    
    .spinner {
      width: 32px;
      height: 32px;
      border: 3px solid var(--color-border);
      border-top-color: var(--color-text-secondary);
      border-radius: 50%;
      animation: spin ${t.d1} linear infinite;
    }
    
    @keyframes spin {
      to { transform: rotate(360deg); }
    }
    
    /* Toast */
    .evalops-toast {
      position: fixed;
      bottom: 80px;
      left: 50%;
      transform: translateX(-50%) translateY(20px);
      padding: var(--space-3, 12px) var(--space-6, 24px);
      background: var(--color-text-primary);
      color: white;
      border-radius: var(--radius-full, 999px);
      font-size: ${t.f3};
      opacity: 0;
      transition: all ${DURATION.SLOW}ms ${EASING.STANDARD};
      z-index: var(--z-tooltip);
    }
    
    .evalops-toast--visible {
      opacity: 1;
      transform: translateX(-50%) translateY(0);
    }
    
    .evalops-toast--error {
      background: var(--color-semantic-error);
    }

    .evalops-toast--success {`;
}

export function getEvalOpsControlStyles(t: EvalOpsCssTokens): string {
  return `${part1(t)}\n${part2(t)}`;
}
