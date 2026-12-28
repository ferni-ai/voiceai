/**
 * Life Context Dashboard Pattern & Trigger Styles
 *
 * @module life-context-dashboard/styles-cards
 */

import type { LifeContextCssTokens } from './types.js';

export function getLifeContextCardStyles(t: LifeContextCssTokens): string {
  return `  /* Patterns */
  .life-context-patterns {
    margin-bottom: var(--space-8, 32px);
  }

  .life-context-pattern {
    padding: var(--space-4, 16px);
    background: ${t.c14};
    border-radius: var(--radius-lg, 12px);
    border: 1px solid ${t.c9};
    margin-bottom: var(--space-3, 12px);
  }

  .life-context-pattern:last-child {
    margin-bottom: 0;
  }

  .life-context-pattern__header {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    margin-bottom: var(--space-2, 8px);
  }

  .life-context-pattern__name {
    font-size: ${t.fs15};
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .life-context-pattern__severity {
    font-size: ${t.fs10};
    padding: 2px 6px;
    border-radius: var(--radius-full, 9999px);
    font-weight: 500;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  .life-context-pattern__severity--low {
    background: ${t.c1};
    color: var(--color-ferni-text);
  }

  .life-context-pattern__severity--medium {
    background: ${t.c2};
    color: var(--color-jordan-text);
  }

  .life-context-pattern__severity--high {
    background: ${t.c13};
    color: var(--color-maya-text);
  }

  .life-context-pattern__insight {
    font-size: ${t.fs14};
    color: var(--color-text-secondary);
    line-height: 1.5;
  }

  .life-context-pattern__domains {
    display: flex;
    gap: var(--space-2, 8px);
    margin-top: var(--space-2, 8px);
    flex-wrap: wrap;
  }

  .life-context-pattern__domain-tag {
    font-size: ${t.fs11};
    padding: 2px 8px;
    border-radius: var(--radius-full, 9999px);
    background: ${t.c15};
    color: var(--color-text-muted);
  }

  /* Triggers */
  .life-context-triggers {
    margin-bottom: var(--space-4, 16px);
  }

  .life-context-trigger {
    padding: var(--space-4, 16px);
    border-radius: var(--radius-lg, 12px);
    margin-bottom: var(--space-3, 12px);
    border-left: 4px solid;
  }

  .life-context-trigger:last-child {
    margin-bottom: 0;
  }

  .life-context-trigger__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: var(--space-2, 8px);
  }

  .life-context-trigger__category {
    font-size: ${t.fs11};
    padding: 2px 8px;
    border-radius: var(--radius-full, 9999px);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  .life-context-trigger__priority {
    font-size: ${t.fs11};
    color: var(--color-text-muted);
    font-weight: 500;
  }

  .life-context-trigger__message {
    font-size: ${t.fs14};
    color: var(--color-text-primary);
    font-weight: 500;
    margin-bottom: var(--space-2, 8px);
  }

  .life-context-trigger__response {
    font-size: ${t.fs13};
    color: var(--color-text-secondary);
    font-style: italic;
    line-height: 1.4;
  }

  .life-context-trigger__persona {
    font-size: ${t.fs11};
    color: var(--color-text-muted);
    margin-top: var(--space-2, 8px);
  }`;
}
