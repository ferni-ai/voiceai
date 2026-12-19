/**
 * Life Context Dashboard Empty State & Preview Styles
 *
 * @module life-context-dashboard/styles-empty
 */

import type { LifeContextCssTokens } from './types.js';

function partEmptyHero(t: LifeContextCssTokens): string {
  return `  /* Empty State - Storytelling Design */
  .life-context-empty {
    padding: var(--space-6, 24px) var(--space-4, 16px);
  }
  
  .life-context-empty--centered {
    text-align: center;
    padding: var(--space-8, 32px) var(--space-4, 16px);
  }

  .life-context-empty__hero {
    display: flex;
    gap: var(--space-4, 16px);
    align-items: flex-start;
    margin-bottom: var(--space-6, 24px);
  }

  .life-context-empty__icon {
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    opacity: 0.6;
    color: var(--color-ferni-text);
  }
  
  .life-context-empty--centered .life-context-empty__icon {
    margin: 0 auto var(--space-3, 12px);
  }

  .life-context-empty__icon svg {
    width: 100%;
    height: 100%;
  }
  
  .life-context-empty__text {
    flex: 1;
  }

  .life-context-empty__title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs18};
    font-weight: 600;
    color: var(--color-text-primary);
    margin: 0 0 var(--space-2, 8px) 0;
    line-height: 1.3;
  }

  .life-context-empty__message {
    font-size: ${t.fs14};
    color: var(--color-text-secondary);
    line-height: 1.5;
    margin: 0;
  }`;
}

function partEmptyPreviewAndCta(t: LifeContextCssTokens): string {
  return `  /* Preview Section - What's Coming */
  .life-context-empty__preview {
    margin-bottom: var(--space-6, 24px);
  }
  
  .life-context-empty__preview-label {
    font-size: ${t.fs11};
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-text-muted);
    margin-bottom: var(--space-3, 12px);
  }
  
  .life-context-empty__domains {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: var(--space-2, 8px);
  }
  
  .life-context-empty__domain {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1, 4px);
    padding: var(--space-3, 12px) var(--space-2, 8px);
    background: ${t.c16};
    border-radius: var(--radius-lg, 12px);
    opacity: 0.6;
    transition: opacity ${t.d3} ease;
  }
  
  .life-context-empty__domain:hover {
    opacity: 0.8;
  }
  
  .life-context-empty__domain-icon {
    width: 24px;
    height: 24px;
  }
  
  .life-context-empty__domain-icon svg {
    width: 100%;
    height: 100%;
  }
  
  .life-context-empty__domain-name {
    font-size: ${t.fs11};
    font-weight: 500;
    color: var(--color-text-secondary);
    text-align: center;
  }
  
  /* Connections Preview */
  .life-context-empty__connections {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2, 8px);
    padding: var(--space-4, 16px);
    background: ${t.c16};
    border-radius: var(--radius-lg, 12px);
    margin-bottom: var(--space-6, 24px);
    opacity: 0.5;
  }
  
  .life-context-empty__connection-dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--color-text-muted);
  }
  
  .life-context-empty__connection-line {
    width: 24px;
    height: 2px;
    background: var(--color-border-subtle);
    border-radius: 1px;
  }
  
  /* Vision Statement */
  .life-context-empty__vision {
    text-align: center;
    font-size: ${t.fs14};
    color: var(--color-text-muted);
    font-style: italic;
    padding: var(--space-4, 16px) var(--space-2, 8px);
    border-top: 1px solid ${t.c9};
    margin-bottom: var(--space-4, 16px);
  }
  
  /* CTA Section */
  .life-context-empty__cta {
    text-align: center;
  }
  
  .life-context-empty__cta-btn {
    padding: var(--space-3, 12px) var(--space-5, 20px);
    border-radius: var(--radius-full, 9999px);
    font-size: ${t.fs15};
    font-weight: 500;
    cursor: pointer;
    transition: all ${t.d3} ease;
    border: none;
    background: var(--color-ferni);
    color: white;
  }
  
  .life-context-empty__cta-btn:hover {
    background: var(--color-ferni-dark);
    transform: translateY(-1px);
  }`;
}

export function getLifeContextEmptyStyles(t: LifeContextCssTokens): string {
  return `${partEmptyHero(t)}\n  \n${partEmptyPreviewAndCta(t)}`;
}
