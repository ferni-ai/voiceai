/**
 * Life Context Dashboard Loading, Footer, Motion & Dark Theme Styles
 *
 * @module life-context-dashboard/styles-states
 */

import type { LifeContextCssTokens } from './types.js';

export function getLifeContextStateStyles(t: LifeContextCssTokens): string {
  return `  /* Loading */
  .life-context-loading {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: var(--space-12, 48px);
  }

  .life-context-spinner {
    width: 40px;
    height: 40px;
    border: 4px solid ${t.c9};
    border-top-color: var(--color-ferni-text);
    border-radius: 50%;
    animation: life-context-spin ${t.d4} linear infinite;
  }

  @keyframes life-context-spin {
    to { transform: rotate(360deg); }
  }

  .life-context-loading__text {
    margin-top: var(--space-4, 16px);
    font-size: ${t.fs14};
    color: var(--color-text-secondary);
  }

  /* Footer */
  .life-context-modal__footer {
    padding: var(--space-4, 16px) var(--space-6, 24px);
    border-top: 1px solid ${t.c9};
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-shrink: 0;
  }

  .life-context-modal__footer-info {
    font-size: ${t.fs12};
    color: var(--color-text-muted);
  }

  /* Reduced motion */
  @media (prefers-reduced-motion: reduce) {
    .life-context-modal-overlay,
    .life-context-modal,
    .life-context-domain-card,
    .life-context-score-card__bar-fill {
      transition: none;
    }
    .life-context-spinner {
      animation: none;
    }
  }

  /* Dark theme */
  [data-theme="midnight"] .life-context-modal {
    background: var(--color-background-elevated);
  }

  [data-theme="midnight"] .life-context-modal__header,
  [data-theme="midnight"] .life-context-modal__footer {
    border-color: ${t.c17};
  }

  [data-theme="midnight"] .life-context-score-card,
  [data-theme="midnight"] .life-context-domain-card,
  [data-theme="midnight"] .life-context-pattern {
    background: var(--color-background-secondary);
    border-color: ${t.c17};
  }

  [data-theme="midnight"] .life-context-modal__close {
    background: var(--color-background-tertiary);
    color: var(--color-text-secondary);
  }

  [data-theme="midnight"] .life-context-modal__close:hover,
  [data-theme="midnight"] .life-context-modal__close:focus-visible {
    background: var(--color-background-secondary);
    color: var(--color-text-primary);
  }

  [data-theme="midnight"] .life-context-spinner {
    border-color: ${t.c17};
    border-top-color: var(--color-accent-secondary);
  }
  
  [data-theme="midnight"] .life-context-empty__title {
    color: var(--color-text-primary);
  }
  
  [data-theme="midnight"] .life-context-empty__domain {
    background: var(--color-background-secondary);
  }
  
  [data-theme="midnight"] .life-context-empty__connections {
    background: var(--color-background-secondary);
  }
  
  [data-theme="midnight"] .life-context-empty__vision {
    border-top-color: ${t.c17};
  }
`;
}
