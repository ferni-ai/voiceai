/**
 * Life Context Dashboard Layout, Scores & Domain Styles
 *
 * @module life-context-dashboard/styles-layout
 */

import type { LifeContextCssTokens } from './types.js';

function partHeader(t: LifeContextCssTokens): string {
  return `
  .life-context-modal-overlay {
    position: fixed;
    inset: 0;
    z-index: var(--z-modal-backdrop);
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    pointer-events: none;
    transition: opacity ${t.d1} ease-out;
  }

  .life-context-modal-overlay.visible {
    opacity: 1;
    pointer-events: auto;
  }

  .life-context-modal-backdrop {
    position: absolute;
    inset: 0;
    background: ${t.c6};
  }

  .life-context-modal {
    position: relative;
    width: 95%;
    max-width: clamp(476px, 90vw, 680px);
    max-height: 90vh;
    background: ${t.c7};
    border: 1px solid ${t.c8};
    border-radius: var(--radius-xl, 20px);
    box-shadow: ${t.s1};
    overflow: hidden;
    display: flex;
    flex-direction: column;
    transform: scale(0.95);
    transition: transform ${t.d2} var(--ease-spring);
  }

  .life-context-modal-overlay.visible .life-context-modal {
    transform: scale(1);
  }

  /* Header */
  .life-context-modal__header {
    padding: var(--space-6, 24px);
    border-bottom: 1px solid ${t.c9};
    flex-shrink: 0;
    text-align: center;
  }

  .life-context-modal__eyebrow {
    font-size: ${t.fs11};
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--color-ferni-text);
    margin-bottom: var(--space-1, 4px);
  }

  .life-context-modal__title {
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    font-size: ${t.fs24};
    font-weight: 700;
    color: var(--color-text-primary);
    margin: 0;
  }

  .life-context-modal__subtitle {
    font-size: ${t.fs14};
    color: var(--color-text-secondary);
    margin-top: var(--space-1, 4px);
  }

  .life-context-modal__close {
    position: absolute;
    top: var(--space-4, 16px);
    inset-inline-end: var(--space-4, 16px);
    width: 32px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 50%;
    background: ${t.c10};
    color: var(--color-text-secondary);
    border: none;
    cursor: pointer;
    transition: all ${t.d3} ease;
  }

  .life-context-modal__close:hover,
  .life-context-modal__close:focus-visible {
    background: ${t.c11};
    color: var(--color-text-primary);
  }

  .life-context-modal__close:focus-visible {
    outline: 2px solid var(--color-accent-primary, var(--color-ferni));
    outline-offset: 2px;
  }

  /* Content */
  .life-context-modal__content {
    flex: 1;
    overflow-y: auto;
    padding: var(--space-6, 24px);
  }`;
}

function partScoresAndDomains(t: LifeContextCssTokens): string {
  return `  /* Score Summary */
  .life-context-scores {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-4, 16px);
    margin-bottom: var(--space-8, 32px);
  }

  .life-context-score-card {
    text-align: center;
    padding: var(--space-5, 20px);
    background: ${t.c12};
    border-radius: var(--radius-lg, 12px);
    border: 1px solid ${t.c9};
  }

  .life-context-score-card__value {
    font-size: ${t.fs36};
    font-weight: 700;
    font-family: var(--font-display, 'Plus Jakarta Sans', sans-serif);
    color: var(--color-text-primary);
  }

  .life-context-score-card__value--good {
    color: var(--color-ferni-text);
  }

  .life-context-score-card__value--warning {
    color: var(--color-jordan-text);
  }

  .life-context-score-card__value--concern {
    color: var(--color-maya-text);
  }

  .life-context-score-card__label {
    font-size: ${t.fs13};
    color: var(--color-text-secondary);
    margin-top: var(--space-1, 4px);
  }

  .life-context-score-card__bar {
    height: 6px;
    background: ${t.c9};
    border-radius: var(--radius-full, 9999px);
    margin-top: var(--space-3, 12px);
    overflow: hidden;
  }

  .life-context-score-card__bar-fill {
    height: 100%;
    border-radius: var(--radius-full, 9999px);
    transition: width ${t.d2} ease-out;
  }

  /* Section Title */
  .life-context-section-title {
    font-size: ${t.fs13};
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--color-text-muted);
    margin-bottom: var(--space-3, 12px);
  }

  /* Domain Cards */
  .life-context-domains {
    margin-bottom: var(--space-8, 32px);
  }

  .life-context-domain-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: var(--space-3, 12px);
  }

  .life-context-domain-card {
    padding: var(--space-4, 16px);
    background: ${t.c12};
    border-radius: var(--radius-lg, 12px);
    border: 1px solid ${t.c9};
    transition: border-color ${t.d3} ease;
  }

  .life-context-domain-card:hover {
    border-color: var(--persona-primary, var(--color-ferni));
  }

  .life-context-domain-card__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: var(--space-2, 8px);
  }

  .life-context-domain-card__name {
    display: flex;
    align-items: center;
    gap: var(--space-2, 8px);
    font-size: ${t.fs14};
    font-weight: 600;
    color: var(--color-text-primary);
  }

  .life-context-domain-card__icon {
    width: 16px;
    height: 16px;
  }

  .life-context-domain-card__icon svg {
    width: 100%;
    height: 100%;
  }

  .life-context-domain-card__level {
    font-size: ${t.fs11};
    padding: 2px 8px;
    border-radius: var(--radius-full, 9999px);
    font-weight: 500;
  }

  .life-context-domain-card__level--low {
    background: ${t.c1};
    color: var(--color-ferni-text);
  }

  .life-context-domain-card__level--medium {
    background: ${t.c2};
    color: var(--color-jordan-text);
  }

  .life-context-domain-card__level--high {
    background: ${t.c13};
    color: var(--color-maya-text);
  }

  .life-context-domain-card__reason {
    font-size: ${t.fs13};
    color: var(--color-text-secondary);
    line-height: 1.4;
  }

  .life-context-domain-card__persona {
    font-size: ${t.fs11};
    color: var(--color-text-muted);
    margin-top: var(--space-2, 8px);
  }`;
}

export function getLifeContextLayoutStyles(t: LifeContextCssTokens): string {
  return `${partHeader(t)}\n\n${partScoresAndDomains(t)}`;
}
