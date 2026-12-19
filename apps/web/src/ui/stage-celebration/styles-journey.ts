/**
 * Journey Panel Layout, Stage & Stats Styles
 *
 * Verbatim CSS extracted from the monolith with literal values supplied by
 * the facade to preserve byte-for-byte visual parity.
 *
 * @module stage-celebration/styles-journey
 */

import { DURATION, EASING } from '../../config/animation-constants.js';
import type { StageCssTokens } from './types.js';

function part1(t: StageCssTokens): string {
  return `    }
    
    .stage-tagline {
      font-family: var(--font-body, 'Inter', sans-serif);
      font-size: var(--text-sm, 14px);
      color: ${t.c6};
    }
    
    .stage-description {
      font-family: var(--font-body, 'Inter', sans-serif);
      font-size: var(--text-base, 16px);
      color: ${t.c6};
      line-height: var(--leading-relaxed, 1.6);
      margin-bottom: var(--space-6, 24px);
      padding: var(--space-4, 16px);
      background: ${t.c7};
      border-radius: var(--radius-lg, 12px);
      border-left: 3px solid ${t.c9};
    }
    
    /* Progress Section */
    .progress-section {
      margin-bottom: var(--space-6, 24px);
    }
    
    .progress-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: var(--space-3, 12px);
    }
    
    .progress-label {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-sm, 14px);
      font-weight: var(--font-weight-medium, 500);
      color: ${t.c5};
    }
    
    .progress-next {
      font-family: var(--font-body, 'Inter', sans-serif);
      font-size: var(--text-xs, 12px);
      color: ${t.c8};
    }
    
    .progress-bar {
      height: 8px;
      background: ${t.c7};
      border-radius: var(--radius-full, 9999px);
      overflow: hidden;
      margin-bottom: var(--space-2, 8px);
    }
    
    .progress-fill {
      height: 100%;
      background: linear-gradient(90deg, ${t.c21} 0%, ${t.c9} 100%);
      border-radius: var(--radius-full, 9999px);
      transition: width ${DURATION.SLOW}ms ${EASING.STANDARD};
    }
    
    .progress-requirement {
      font-family: var(--font-body, 'Inter', sans-serif);
      font-size: var(--text-xs, 12px);
      color: ${t.c8};
    }
    
    /* Stats Grid */
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: var(--space-3, 12px);
      margin-bottom: var(--space-6, 24px);
    }
    
    .stat-card {
      text-align: center;
      padding: var(--space-4, 16px) var(--space-3, 12px);
      background: ${t.c7};
      border-radius: var(--radius-lg, 12px);
      transition: transform ${t.d1} ease-out, opacity ${t.d1} ease-out;
    }
    
    .stat-card:hover {
      background: ${t.c20};
    }
    
    .stat-icon {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      margin: 0 auto var(--space-2, 8px);
      color: var(--color-accent-text);
    }
    
    .stat-icon svg {
      width: 20px;
      height: 20px;
    }
    
    .stat-value {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-xl, 20px);
      font-weight: var(--font-weight-bold, 700);
      color: ${t.c5};
      margin-bottom: var(--space-1, 4px);
    }
    
    .stat-label {
      font-family: var(--font-body, 'Inter', sans-serif);
      font-size: var(--text-xs, 12px);
      color: ${t.c8};
    }
    `;
}

function part2(t: StageCssTokens): string {
  return `    /* Memories Section */
    .memories-section {
      border-top: 1px solid ${t.c19};
      padding-top: var(--space-5, 20px);
    }
    
    .memories-header {
      display: flex;
      align-items: center;
      gap: var(--space-2, 8px);
      margin-bottom: var(--space-4, 16px);
    }
    
    .memories-icon {
      color: var(--color-accent-text);
    }
    
    .memories-icon svg {
      width: 18px;
      height: 18px;
    }
    
    .memories-title {
      font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
      font-size: var(--text-sm, 14px);
      font-weight: var(--font-weight-semibold, 600);
      color: ${t.c5};
      margin: 0;
    }
    
    .memories-list {
      display: flex;
      flex-direction: column;
      gap: var(--space-2, 8px);
    }
    
    .memory-item {
      display: flex;
      align-items: center;
      gap: var(--space-3, 12px);
      padding: var(--space-3, 12px);
      background: ${t.c7};
      border-radius: var(--radius-md, 8px);
      transition: transform ${t.d1} ease-out, opacity ${t.d1} ease-out;
    }
    
    .memory-item:hover {
      background: ${t.c20};
    }
    
    .memory-icon-wrapper {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 32px;
      height: 32px;
      background: ${t.c12};
      border-radius: var(--radius-full, 9999px);
      color: var(--color-accent-text);
      flex-shrink: 0;
    }
    
    .memory-icon-wrapper svg {
      width: 16px;
      height: 16px;
    }
    
    .memory-content {
      flex: 1;
      min-width: 0;
    }
    
    .memory-title {
      font-family: var(--font-body, 'Inter', sans-serif);
      font-size: var(--text-sm, 14px);
      color: ${t.c5};
      margin-bottom: 2px;
    }
    
    .memory-date {
      font-family: var(--font-body, 'Inter', sans-serif);
      font-size: var(--text-xs, 12px);
      color: ${t.c8};
    }
    
    .no-memories {
      text-align: center;
      padding: var(--space-6, 24px);
      color: ${t.c8};
      font-style: italic;
    }
    
    .no-memories-icon {
      display: flex;
      align-items: center;
      justify-content: center;
      width: 48px;
      height: 48px;
      margin: 0 auto var(--space-3, 12px);
      background: ${t.c7};
      border-radius: var(--radius-full, 9999px);
      color: ${t.c8};
    }
    
    .no-memories-icon svg {
      width: 24px;
      height: 24px;
    }
    
    .no-memories-text {
      font-family: var(--font-body, 'Inter', sans-serif);
      font-size: var(--text-sm, 14px);
    }
    
    /* Memory Filters */`;
}

function part3(): string {
  return `    .memories-filters {
      display: flex;
      gap: var(--space-2, 8px);
      margin-bottom: var(--space-4, 16px);
      flex-wrap: wrap;
    }
    
    .memory-filter {`;
}

export function getJourneyPanelStyles(t: StageCssTokens): string {
  return `${part1(t)}\n${part2(t)}\n${part3()}`;
}
