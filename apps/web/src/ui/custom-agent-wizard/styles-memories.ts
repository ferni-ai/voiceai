/**
 * Custom Agent Wizard Memories & Review Styles
 *
 * @module custom-agent-wizard/styles-memories
 */

import { DURATION } from '../../config/animation-constants.js';

export function getWizardMemoriesStyles(): string {
  return `
    /* Memories */
    .memory-types {
      display: flex;
      gap: var(--space-sm, 8px);
      justify-content: center;
      margin-bottom: var(--space-xl, 32px);
    }

    .memory-type-btn {
      display: flex;
      align-items: center;
      gap: var(--space-xs, 4px);
      padding: var(--space-sm, 12px) var(--space-md, 16px);
      background: var(--color-bg-secondary);
      border: 1px solid var(--color-border-subtle);
      border-radius: var(--radius-md, 8px);
      color: var(--color-text-primary);
      font-size: var(--text-sm);
      cursor: pointer;
      transition: all ${DURATION.FAST}ms;
    }

    .memory-type-btn:hover {
      background: var(--color-bg-tertiary);
      border-color: var(--color-accent-primary);
    }

    .memories-list {
      display: grid;
      gap: var(--space-sm, 8px);
    }

    .memory-item {
      display: flex;
      align-items: center;
      gap: var(--space-sm, 8px);
      padding: var(--space-sm, 12px);
      background: var(--color-bg-secondary);
      border-radius: var(--radius-md, 8px);
    }

    .memory-type-badge {
      font-size: var(--text-2xs);
      padding: 2px 8px;
      background: var(--color-accent-primary);
      color: var(--color-text-on-accent);
      border-radius: var(--radius-sm, 4px);
      text-transform: uppercase;
    }

    .memory-preview {
      flex: 1;
      font-size: var(--text-sm);
      color: var(--color-text-muted);
      margin: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .memory-remove {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      border: none;
      background: transparent;
      color: var(--color-text-dimmed);
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .memory-remove:hover {
      background: var(--color-semantic-error-tint);
      color: var(--color-semantic-error);
    }

    .no-memories-hint,
    .journal-hint {
      text-align: center;
      color: var(--color-text-muted);
      font-size: var(--text-base);
      margin-bottom: var(--space-lg, 24px);
    }

    /* Review Section */
    .review-section {
      margin-top: var(--space-xl, 32px);
      padding-top: var(--space-xl, 32px);
      border-top: 1px solid var(--color-border-subtle);
    }

    .review-title {
      font-size: var(--text-lg);
      font-weight: 600;
      margin: 0 0 var(--space-md, 16px);
      color: var(--color-text-primary);
      text-align: center;
    }

    .review-summary {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: var(--space-md, 16px);
    }

    .summary-item {
      display: flex;
      flex-direction: column;
      gap: var(--space-2xs, 2px);
    }

    .summary-label {
      font-size: var(--text-xs);
      color: var(--color-text-dimmed);
      text-transform: uppercase;
    }

    .summary-value {
      font-size: var(--text-base);
      color: var(--color-text-primary);
    }
  `;
}
